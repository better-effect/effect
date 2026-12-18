import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Dialog } from './dialogs.ts';
import { bottomOf, DIALOGS, lastLine, looksLikeApproval, matchDialog } from './dialogs.ts';
import type { StateError } from './errors.ts';
import { ESC_SETTLE_MS, MAX_DIALOG_ANSWERS, patchRun } from './launch-kit.ts';
import type { LaunchDeps } from './launch-kit.ts';
import { DIALOG_SETTLE_MS, recordOf, setToken } from './session-kit.ts';
import type { DialogOutcome } from './steps.ts';
import { tried } from './try-op.ts';

const SCREEN = 'visible';

function noticeOf(slot: string): string {
  return `block:${slot}`;
}

function release(deps: LaunchDeps, key: string, slot: string): DialogOutcome {
  deps.memory.blockedSince.delete(key);
  deps.memory.escSent.delete(key);
  deps.notices.delete(noticeOf(slot));
  return { kind: 'released' };
}

function tellPerson(deps: LaunchDeps, slot: string, screen: string): Op<void> {
  return op('dialog-tell-person')(async (ctx) => {
    const notice = noticeOf(slot);
    if (deps.notices.has(notice)) return;
    deps.notices.add(notice);
    const record = recordOf(deps, slot);
    if (record?.herdr !== null && record !== undefined) {
      const issue = record.run === null ? '' : `#${String(record.run.issue)} `;
      await ctx.use(setToken(deps, record.herdr.paneId, `${issue}needs you`));
    }
    await ctx.use(tried(deps.herdr.notify(`agent-director: ${slot} is blocked`, lastLine(screen))));
    deps.log.event({ slot, event: 'blocked-unknown', detail: { screen: bottomOf(screen) } });
  });
}

function answered(
  deps: LaunchDeps,
  slot: string,
  keys: readonly string[],
  name: string,
): Op<DialogOutcome, StateError> {
  return op<{ errors: StateError }>('dialog-answer')(async (ctx) => {
    await ctx.use(
      patchRun(deps, slot, (run) => ({ ...run, dialogAnswers: run.dialogAnswers + 1 })),
    );
    const sent = await ctx.use(tried(deps.herdr.sendKeys(slot, keys)));
    if (!sent.ok) return { kind: 'still-blocked' };
    deps.log.event({ slot, event: 'dialog-answered', detail: { dialog: name } });
    await deps.clock.sleep(DIALOG_SETTLE_MS, { signal: ctx.signal });
    const after = await ctx.use(tried(deps.herdr.agent(slot)));
    const status = after.ok ? after.value?.status : undefined;
    return status === 'idle' || status === 'done'
      ? { kind: 'answered', dialog: name }
      : { kind: 'still-blocked' };
  });
}

function silent(deps: LaunchDeps, slot: string, key: string): Op<DialogOutcome | undefined> {
  return op('dialog-silent')(async (ctx) => {
    const sent = await ctx.use(tried(deps.herdr.sendKeys(slot, ['esc'])));
    if (!sent.ok) return undefined;
    await deps.clock.sleep(ESC_SETTLE_MS, { signal: ctx.signal });
    const found = await ctx.use(tried(deps.herdr.agent(slot)));
    const agent = found.ok ? found.value : undefined;
    if (agent?.status === 'blocked') return { kind: 'failed', cause: 'blocked-dialog' };
    if (agent === undefined) return release(deps, key, slot);
    const read = await ctx.use(tried(deps.herdr.read(slot, SCREEN)));
    return read.ok && looksLikeApproval(read.value)
      ? { kind: 'failed', cause: 'blocked-dialog' }
      : release(deps, key, slot);
  });
}

function escalate(
  deps: LaunchDeps,
  slot: string,
  key: string,
  since: number,
): Op<DialogOutcome, StateError> {
  return op<{ errors: StateError }>('dialog-escalate')(async (ctx): Promise<DialogOutcome> => {
    const quiet = deps.clock.now() - since >= deps.silenceMs && !deps.memory.escSent.has(key);
    if (!quiet) return { kind: 'waiting-person', since };
    deps.memory.escSent.add(key);
    const ended = await ctx.use(silent(deps, slot, key));
    return ended ?? { kind: 'waiting-person', since };
  });
}

function knownDialog(deps: LaunchDeps, slot: string, screen: string): Dialog | undefined {
  const record = recordOf(deps, slot);
  if (record === undefined || (record.run?.dialogAnswers ?? 0) >= MAX_DIALOG_ANSWERS) {
    return undefined;
  }
  return matchDialog(screen, record.harness, 'run', deps.dialogs ?? DIALOGS);
}

function handle(deps: LaunchDeps, slot: string, screen: string): Op<DialogOutcome, StateError> {
  return op<{ errors: StateError }>('dialog-handle')(async (ctx): Promise<DialogOutcome> => {
    const key = recordOf(deps, slot)?.run?.runId ?? slot;
    const since = deps.memory.blockedSince.get(key) ?? deps.clock.now();
    deps.memory.blockedSince.set(key, since);
    const dialog = knownDialog(deps, slot, screen);
    if (dialog !== undefined) return ctx.use(answered(deps, slot, dialog.keys, dialog.name));
    await ctx.use(tellPerson(deps, slot, screen));
    return ctx.use(escalate(deps, slot, key, since));
  });
}

export function answerDialog(
  deps: LaunchDeps,
  input: { readonly slot: string },
): Op<DialogOutcome, StateError> {
  return op<{ errors: StateError }>('answer-dialog')(async (ctx): Promise<DialogOutcome> => {
    const { slot } = input;
    const key = recordOf(deps, slot)?.run?.runId ?? slot;
    const found = await ctx.use(tried(deps.herdr.agent(slot)));
    if (!found.ok) return { kind: 'still-blocked' };
    if (found.value === undefined) return release(deps, key, slot);
    const read = await ctx.use(tried(deps.herdr.read(slot, SCREEN)));
    const screen = read.ok ? read.value : '';
    if (found.value.status !== 'blocked' && !looksLikeApproval(screen)) {
      return release(deps, key, slot);
    }
    return ctx.use(handle(deps, slot, screen));
  });
}
