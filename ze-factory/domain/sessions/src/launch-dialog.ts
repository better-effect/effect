import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { bottomOf, lastLine, showsDialog } from './dialogs.ts';
import type { StateError } from '@better-effect/zf-model';
import type { LaunchDeps } from './launch-kit.ts';
import { parkOf, recordOf, setSummary } from './session-kit.ts';
import type { DialogOutcome } from './launch-types.ts';
import { tried } from '@better-effect/zf-model';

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

function giveUp(deps: LaunchDeps, slot: string): Op<DialogOutcome, StateError> {
  return op<{ errors: StateError }>('dialog-give-up')(async (ctx): Promise<DialogOutcome> => {
    await ctx.use(parkOf(deps, slot, 'blocked-dialog', 'a dialog that nobody answered'));
    return { kind: 'failed', cause: 'blocked-dialog' };
  });
}

function escalate(deps: LaunchDeps, slot: string, since: number): Op<DialogOutcome, StateError> {
  return op<{ errors: StateError }>('dialog-escalate')(async (ctx): Promise<DialogOutcome> => {
    const quiet = deps.clock.now() - since >= deps.silenceMs;
    return quiet ? ctx.use(giveUp(deps, slot)) : { kind: 'waiting-person', since };
  });
}

function handle(deps: LaunchDeps, slot: string, screen: string): Op<DialogOutcome, StateError> {
  return op<{ errors: StateError }>('dialog-handle')(async (ctx): Promise<DialogOutcome> => {
    const key = recordOf(deps, slot)?.run?.runId ?? slot;
    const since = deps.memory.blockedSince.get(key) ?? deps.clock.now();
    deps.memory.blockedSince.set(key, since);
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
