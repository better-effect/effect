import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { bottomOf, lastLine, matchDialog, showsDialog } from './dialogs.ts';
import type { Dialog } from '@better-effect/zf-harness-contract/internal/contract.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import { MAX_DIALOG_ANSWERS, patchRun } from './launch-kit.ts';
import type { LaunchDeps } from './launch-kit.ts';
import { DIALOG_SETTLE_MS, dialogsOf, patchSession, recordOf, setSummary } from './session-kit.ts';
import type { DialogOutcome } from './launch-types.ts';
import { tried } from '@better-effect/zf-model/internal/try-op.ts';

function noticeOf(slot: string): string {
  return `block:${slot}`;
}

function release(deps: LaunchDeps, key: string, slot: string): DialogOutcome {
  deps.memory.blockedSince.delete(key);
  deps.notices.delete(noticeOf(slot));
  return { kind: 'released' };
}

function tellPerson(deps: LaunchDeps, slot: string, screen: string): Op<void> {
  return op('dialog-tell-person')(async (ctx) => {
    const notice = noticeOf(slot);
    if (deps.notices.has(notice)) return;
    deps.notices.add(notice);
    const record = recordOf(deps, slot);
    if (record?.terminal !== null && record !== undefined) {
      const issue = record.run === null ? '' : `#${String(record.run.issue)} `;
      await ctx.use(setSummary(deps, record.slot, `${issue}needs you`));
    }
    deps.log.warn(`agent-director: ${slot} is blocked: ${lastLine(screen)}`);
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
    const sent = await ctx.use(tried(deps.core.keys(slot, keys)));
    if (!sent.ok) return { kind: 'still-blocked' };
    deps.log.event({ slot, event: 'dialog-answered', detail: { dialog: name } });
    await deps.clock.sleep(DIALOG_SETTLE_MS, { signal: ctx.signal });
    const after = await ctx.use(tried(deps.core.agent(slot)));
    const status = after.ok ? after.value?.status : undefined;
    return status === 'idle' || status === 'done'
      ? { kind: 'answered', dialog: name }
      : { kind: 'still-blocked' };
  });
}

function giveUp(deps: LaunchDeps, slot: string): Op<DialogOutcome, StateError> {
  return op<{ errors: StateError }>('dialog-give-up')(async (ctx): Promise<DialogOutcome> => {
    await ctx.use(patchSession(deps, slot, { state: 'needs-person' }));
    return { kind: 'failed', cause: 'blocked-dialog' };
  });
}

function escalate(deps: LaunchDeps, slot: string, since: number): Op<DialogOutcome, StateError> {
  return op<{ errors: StateError }>('dialog-escalate')(async (ctx): Promise<DialogOutcome> => {
    const quiet = deps.clock.now() - since >= deps.silenceMs;
    return quiet ? ctx.use(giveUp(deps, slot)) : { kind: 'waiting-person', since };
  });
}

function knownDialog(deps: LaunchDeps, slot: string, screen: string): Dialog | undefined {
  const record = recordOf(deps, slot);
  if (record === undefined || (record.run?.dialogAnswers ?? 0) >= MAX_DIALOG_ANSWERS) {
    return undefined;
  }
  return matchDialog(screen, deps.dialogs ?? dialogsOf(deps, record.harness), 'run');
}

function handle(deps: LaunchDeps, slot: string, screen: string): Op<DialogOutcome, StateError> {
  return op<{ errors: StateError }>('dialog-handle')(async (ctx): Promise<DialogOutcome> => {
    const key = recordOf(deps, slot)?.run?.runId ?? slot;
    const since = deps.memory.blockedSince.get(key) ?? deps.clock.now();
    deps.memory.blockedSince.set(key, since);
    const dialog = knownDialog(deps, slot, screen);
    if (dialog !== undefined) return ctx.use(answered(deps, slot, dialog.keys, dialog.name));
    await ctx.use(tellPerson(deps, slot, screen));
    return ctx.use(escalate(deps, slot, since));
  });
}

export function answerDialog(
  deps: LaunchDeps,
  input: { readonly slot: string },
): Op<DialogOutcome, StateError> {
  return op<{ errors: StateError }>('answer-dialog')(async (ctx): Promise<DialogOutcome> => {
    const { slot } = input;
    const key = recordOf(deps, slot)?.run?.runId ?? slot;
    const found = await ctx.use(tried(deps.core.agent(slot)));
    if (!found.ok) return { kind: 'still-blocked' };
    if (found.value === undefined) return release(deps, key, slot);
    const read = await ctx.use(tried(deps.core.read(slot)));
    const screen = read.ok ? read.value : '';
    if (found.value.status !== 'blocked' && !showsDialog(screen)) {
      return release(deps, key, slot);
    }
    return ctx.use(handle(deps, slot, screen));
  });
}
