import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { denialFor } from './deny-prompts.ts';
import type { Denial } from './deny-prompts.ts';
import { bottomOf, lastLine, showsDialog } from './dialogs.ts';
import type { StateError } from '@better-effect/zf-model';
import type { LaunchDeps } from './launch-kit.ts';
import { patchRun } from './launch-kit.ts';
import { parkOf, recordOf, setSummary } from './session-kit.ts';
import type { DialogOutcome } from './launch-types.ts';
import { tried } from '@better-effect/zf-model';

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

type Look = 'new' | 'wait' | 'fallback';

function lookAfterSend(deps: LaunchDeps, key: string): Look {
  const seen = deps.memory.denials.get(key);
  const now = deps.clock.now();
  if (seen === undefined || now - seen.seenAt >= STILL_MS) return 'new';
  deps.memory.denials.set(key, { seenAt: now, waited: true });
  return seen.waited ? 'fallback' : 'wait';
}

function sendDenial(
  deps: LaunchDeps,
  slot: string,
  key: string,
  denial: Denial,
): Op<DialogOutcome | undefined, StateError> {
  return op<{ errors: StateError }>('dialog-deny-send')(
    async (ctx): Promise<DialogOutcome | undefined> => {
      const sent = await ctx.use(tried(deps.core.keys(slot, denial.keys)));
      if (!sent.ok) return undefined;
      await ctx.use(
        patchRun(deps, slot, (run) => ({ ...run, dialogAnswers: run.dialogAnswers + 1 })),
      );
      deps.memory.denials.set(key, { seenAt: deps.clock.now(), waited: false });
      deps.memory.blockedSince.delete(key);
      deps.notices.delete(noticeOf(slot));
      deps.log.event({
        slot,
        ...(key === slot ? {} : { runId: key }),
        event: 'prompt-denied',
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
      return ctx.use(sendDenial(deps, slot, key, denial));
    },
  );
}

function denyPrompt(
  deps: LaunchDeps,
  slot: string,
  key: string,
  screen: string,
): Op<DialogOutcome | undefined, StateError> {
  return op<{ errors: StateError }>('dialog-deny-prompt')(
    async (ctx): Promise<DialogOutcome | undefined> => {
      const record = recordOf(deps, slot);
      if (record?.run === null || record === undefined) return undefined;
      const denial = denialFor(screen, deps.harnessOf(record.harness)?.session.denyPrompts ?? []);
      if (denial === undefined) return undefined;
      const look = lookAfterSend(deps, key);
      if (look === 'wait') return { kind: 'still-blocked' };
      if (look === 'fallback' || record.run.dialogAnswers >= MAX_DENIALS) return undefined;
      return ctx.use(denyAfterGrace(deps, slot, key, denial, screen));
    },
  );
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
    const denied = await ctx.use(denyPrompt(deps, slot, key, screen));
    return denied ?? (await ctx.use(handle(deps, slot, screen)));
  });
}
