import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { denialFor } from './deny-prompts.ts';
import type { Denial } from './deny-prompts.ts';
import { bottomOf, lastLine, showsDialog } from './dialogs.ts';
import type { StateError } from '@better-effect/zf-model';
import type { LaunchDeps } from './launch-kit.ts';
import { patchRun } from './launch-kit.ts';
import { slotOf } from '@better-effect/zf-state';
import { parkOf, setSummary } from './session-kit.ts';
import type { DialogOutcome } from './launch-types.ts';
import { tried, valueOp } from '@better-effect/zf-model';

export const MAX_DENIALS = 5;
export const STILL_MS = 60_000;

function noticeOf(slot: string): string {
  return `block:${slot}`;
}

function release(deps: LaunchDeps, key: string, slot: string): DialogOutcome {
  deps.memory.blockedSince.delete(key);
  deps.memory.denials.delete(key);
  deps.notices.delete(noticeOf(slot));
  return { kind: 'released' };
}

function tellPerson(deps: LaunchDeps, slot: string, screen: string): Op<void> {
  return op('dialog-tell-person')(async (ctx) => {
    const notice = noticeOf(slot);
    if (deps.notices.has(notice)) return;
    deps.notices.add(notice);
    const record = slotOf(deps.book.get(), slot);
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
    const key = slotOf(deps.book.get(), slot)?.run?.runId ?? slot;
    const since = deps.memory.blockedSince.get(key) ?? deps.clock.now();
    deps.memory.blockedSince.set(key, since);
    await ctx.use(tellPerson(deps, slot, screen));
    return ctx.use(escalate(deps, slot, since));
  });
}

type Look = 'new' | 'confirm' | 'wait' | 'fallback';

function lookAfterSend(deps: LaunchDeps, key: string, denial: Denial): Look {
  const seen = deps.memory.denials.get(key);
  const now = deps.clock.now();
  if (seen === undefined || now - seen.seenAt >= STILL_MS) return 'new';
  if (seen.step === 'select' && denial.step === 'confirm') {
    return seen.name === denial.prompt.name && seen.what === denial.what ? 'confirm' : 'new';
  }
  deps.memory.denials.set(key, { ...seen, seenAt: now, waited: true });
  return seen.waited ? 'fallback' : 'wait';
}

function sendDenial(
  deps: LaunchDeps,
  slot: string,
  key: string,
  input: { readonly denial: Denial; readonly confirming: boolean },
): Op<DialogOutcome | undefined, StateError> {
  const { denial, confirming } = input;
  return op<{ errors: StateError }>('dialog-deny-send')(
    async (ctx): Promise<DialogOutcome | undefined> => {
      const sent = await ctx.use(tried(deps.core.keys(slot, denial.keys)));
      if (!sent.ok) return undefined;
      if (!confirming) {
        await ctx.use(
          patchRun(deps, slot, (run) => ({ ...run, dialogAnswers: run.dialogAnswers + 1 })),
        );
      }
      deps.memory.denials.set(key, {
        seenAt: deps.clock.now(),
        waited: false,
        step: denial.step,
        name: denial.prompt.name,
        what: denial.what,
      });
      deps.memory.blockedSince.delete(key);
      deps.notices.delete(noticeOf(slot));
      deps.log.event({
        slot,
        ...(key === slot ? {} : { runId: key }),
        event: confirming ? 'prompt-deny-confirmed' : 'prompt-denied',
        detail: { prompt: denial.prompt.name, what: denial.what, keys: denial.keys.join(' ') },
      });
      return { kind: 'denied', prompt: denial.prompt.name };
    },
  );
}

function denyAfterGrace(
  deps: LaunchDeps,
  slot: string,
  key: string,
  denial: Denial,
  screen: string,
): Op<DialogOutcome | undefined, StateError> {
  return op<{ errors: StateError }>('dialog-deny')(
    async (ctx): Promise<DialogOutcome | undefined> => {
      const now = deps.clock.now();
      const since = deps.memory.blockedSince.get(key) ?? now;
      deps.memory.blockedSince.set(key, since);
      if (now - since < (deps.denyGraceMs ?? 0)) {
        await ctx.use(tellPerson(deps, slot, screen));
        return { kind: 'waiting-person', since };
      }
      return ctx.use(sendDenial(deps, slot, key, { denial, confirming: false }));
    },
  );
}

function denyByLook(
  deps: LaunchDeps,
  slot: string,
  key: string,
  input: {
    readonly denial: Denial;
    readonly look: Look;
    readonly screen: string;
    readonly count: number;
  },
): Op<DialogOutcome | undefined, StateError> {
  const { denial, look, screen, count } = input;
  if (look === 'wait') return valueOp<DialogOutcome | undefined>({ kind: 'still-blocked' });
  if (look === 'confirm') return sendDenial(deps, slot, key, { denial, confirming: true });
  if (look === 'fallback' || count >= MAX_DENIALS)
    return valueOp<DialogOutcome | undefined>(undefined);
  return denyAfterGrace(deps, slot, key, denial, screen);
}

function denyPrompt(
  deps: LaunchDeps,
  slot: string,
  key: string,
  screen: string,
): Op<DialogOutcome | undefined, StateError> {
  return op<{ errors: StateError }>('dialog-deny-prompt')(
    async (ctx): Promise<DialogOutcome | undefined> => {
      const record = slotOf(deps.book.get(), slot);
      if (record?.run === null || record === undefined) return undefined;
      const denial = denialFor(screen, deps.harnessOf(record.harness)?.session.denyPrompts ?? []);
      if (denial === undefined) return undefined;
      const look = lookAfterSend(deps, key, denial);
      const count = record.run.dialogAnswers;
      return ctx.use(denyByLook(deps, slot, key, { denial, look, screen, count }));
    },
  );
}

export function answerDialog(
  deps: LaunchDeps,
  input: { readonly slot: string },
): Op<DialogOutcome, StateError> {
  return op<{ errors: StateError }>('answer-dialog')(async (ctx): Promise<DialogOutcome> => {
    const { slot } = input;
    const key = slotOf(deps.book.get(), slot)?.run?.runId ?? slot;
    const found = await ctx.use(tried(deps.core.agent(slot)));
    if (!found.ok) return { kind: 'still-blocked' };
    if (found.value === undefined) return release(deps, key, slot);
    const read = await ctx.use(tried(deps.core.read(slot)));
    const screen = read.ok ? read.value : '';
    if (found.value.status !== 'blocked' && !showsDialog(screen)) {
      return release(deps, key, slot);
    }
    const denied = await ctx.use(denyPrompt(deps, slot, key, screen));
    return denied ?? (await ctx.use(handle(deps, slot, screen)));
  });
}
