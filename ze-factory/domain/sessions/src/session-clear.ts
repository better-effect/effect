import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CORE_LABELS } from '@better-effect/zf-model/internal/constants.ts';
import { lastLine, matchDialog, showsDialog } from './dialogs.ts';
import type { Dialog } from '@better-effect/zf-harness-contract/internal/contract.ts';
import { CORE_CODES } from '@better-effect/zf-model/internal/errors.ts';
import type { CoreError, StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { SlotRecord } from '@better-effect/zf-model/internal/model.ts';
import type { Agent } from '@better-effect/zf-session-host-contract/internal/session-host.ts';
import {
  dialogsOf,
  endHarness,
  liveCore,
  nowIso,
  patchSession,
  recordOf,
  setSummary,
  startedHere,
  unregisteredWhy,
} from './session-kit.ts';
import type { CoreSight, SessionDeps } from './session-kit.ts';
import { saveTranscript } from './session-transcript.ts';
import { startSession } from './session-start.ts';
import { patchSlot } from '@better-effect/zf-state/internal/state-cell.ts';
import type { ClearInput, ClearOutcome } from './session-types.ts';
import { whereLabel } from './slots.ts';
import type { Tried } from '@better-effect/zf-model/internal/try-op.ts';
import { tried, valueOp } from '@better-effect/zf-model/internal/try-op.ts';

export const CLEAR_IDLE_MS = 60_000;
export const CLEAR_CHECK_MS = 5_000;
export const CLEAR_POLL_MS = 3_000;
export const ESC_WAIT_MS = 10_000;
export const RUN_ID_WORDS = 'Work order ';

const DEFERRED = 'deferred' as const;

type Reply<A> = Tried<A, CoreError> | typeof DEFERRED;
type Settled = 'idle' | 'gone' | 'waiting' | typeof DEFERRED;
type Attempt = 'cleared' | 'gone' | 'failed' | 'waiting' | typeof DEFERRED;

function noticeKey(slot: string): string {
  return `clear:${slot}`;
}

function reply<A>(deps: SessionDeps, input: ClearInput, source: Op<A, CoreError>): Op<Reply<A>> {
  return op('clear-call')(async (ctx) => {
    if (input.deadline !== undefined && deps.clock.now() >= input.deadline) return DEFERRED;
    const result = await ctx.use(tried(source));
    if (result.ok) return result;
    const quiet =
      result.error.code === CORE_CODES.noAnswer || result.error.code === CORE_CODES.notInstalled;
    if (!quiet) return result;
    deps.log.event({
      slot: input.slot,
      event: 'clear-deferred',
      detail: { code: result.error.code },
    });
    return DEFERRED;
  });
}

function tellPerson(deps: SessionDeps, slot: string, body: string): Op<void> {
  return op('clear-tell-person')(async (ctx) => {
    deps.log.warn(`agent-director: ${slot} waits for you: ${body}`);
    await ctx.use(setSummary(deps, slot, 'needs you'));
  });
}

function waitForPerson(deps: SessionDeps, input: ClearInput, screen: string): Op<void> {
  return op('clear-wait-for-person')(async (ctx) => {
    const key = noticeKey(input.slot);
    if (deps.notices.has(key)) return;
    deps.notices.add(key);
    await ctx.use(tellPerson(deps, input.slot, lastLine(screen)));
  });
}

function dialogOf(deps: SessionDeps, slot: string, screen: string): Dialog | undefined {
  const record = recordOf(deps, slot);
  return record === undefined
    ? undefined
    : matchDialog(screen, dialogsOf(deps, record.harness), 'run');
}

function blockedScreen(
  deps: SessionDeps,
  input: ClearInput,
  agent: Agent,
  answered: boolean,
): Op<'idle' | 'answered' | 'waiting' | typeof DEFERRED> {
  return op('clear-blocked-screen')(async (ctx) => {
    const read = await ctx.use(reply(deps, input, deps.core.read(input.slot)));
    if (read === DEFERRED) return DEFERRED;
    const screen = read.ok ? read.value : '';
    if (agent.status !== 'blocked' && !showsDialog(screen)) return 'idle';
    const dialog = answered ? undefined : dialogOf(deps, input.slot, screen);
    if (dialog === undefined) {
      await ctx.use(waitForPerson(deps, input, screen));
      return 'waiting';
    }
    const sent = await ctx.use(reply(deps, input, deps.core.keys(input.slot, dialog.keys)));
    return sent === DEFERRED ? DEFERRED : 'answered';
  });
}

type Beat = Settled | 'wait' | 'unknown' | 'answered';

function observe(deps: SessionDeps, input: ClearInput, answered: boolean): Op<Beat> {
  return op('clear-observe')(async (ctx) => {
    const found = await ctx.use(reply(deps, input, deps.core.agent(input.slot)));
    if (found === DEFERRED) return DEFERRED;
    const agent = found.ok ? found.value : undefined;
    if (agent === undefined) return 'gone';
    if (agent.status === 'working') return 'wait';
    if (agent.status === 'unknown' || agent.status === 'error') return 'unknown';
    return ctx.use(blockedScreen(deps, input, agent, answered));
  });
}

function press(deps: SessionDeps, input: ClearInput): Op<typeof DEFERRED | 'pressed'> {
  return op('clear-press-escape')(async (ctx) => {
    const sent = await ctx.use(reply(deps, input, deps.core.keys(input.slot, ['esc'])));
    if (sent === DEFERRED) return DEFERRED;
    await deps.clock.sleep(ESC_WAIT_MS, { signal: ctx.signal });
    return 'pressed';
  });
}

function unreadable(deps: SessionDeps, input: ClearInput): Op<'waiting' | typeof DEFERRED> {
  return op('clear-unreadable')(async (ctx) => {
    const read = await ctx.use(reply(deps, input, deps.core.read(input.slot)));
    if (read === DEFERRED) return DEFERRED;
    await ctx.use(waitForPerson(deps, input, read.ok ? read.value : ''));
    return 'waiting';
  });
}

function expire(
  deps: SessionDeps,
  input: ClearInput,
  beat: 'wait' | 'unknown',
  pressed: boolean,
): Op<Settled | 'pressed'> {
  return op('clear-expire')(async (ctx) => {
    if (beat === 'unknown') return ctx.use(unreadable(deps, input));
    if (pressed) return 'gone';
    const result = await ctx.use(press(deps, input));
    return result === DEFERRED ? DEFERRED : 'pressed';
  });
}

function settle(deps: SessionDeps, input: ClearInput): Op<Settled> {
  return op('clear-settle')(async (ctx) => {
    const until = deps.clock.now() + CLEAR_IDLE_MS;
    let answered = false;
    let pressed = false;
    for (;;) {
      const beat: Beat = await ctx.use(observe(deps, input, answered));
      if (beat !== 'wait' && beat !== 'unknown' && beat !== 'answered') return beat;
      answered ||= beat === 'answered';
      if (beat !== 'answered' && deps.clock.now() >= until) {
        const ended = await ctx.use(expire(deps, input, beat, pressed));
        if (ended !== 'pressed') return ended;
        pressed = true;
        continue;
      }
      await deps.clock.sleep(CLEAR_POLL_MS, { signal: ctx.signal });
    }
  });
}

function passed(deps: SessionDeps, input: ClearInput, now: Agent): Op<boolean | typeof DEFERRED> {
  return op('clear-passed')(async (ctx) => {
    if (now.status !== 'idle' && now.status !== 'done') return false;
    const read = await ctx.use(reply(deps, input, deps.core.read(input.slot)));
    if (read === DEFERRED) return DEFERRED;
    return read.ok && !read.value.includes(input.proofText ?? RUN_ID_WORDS);
  });
}

function checked(deps: SessionDeps, input: ClearInput): Op<Attempt> {
  return op('clear-check')(async (ctx) => {
    for (let round = 0; round < 2; round += 1) {
      await deps.clock.sleep(CLEAR_CHECK_MS, { signal: ctx.signal });
      const found = await ctx.use(reply(deps, input, deps.core.agent(input.slot)));
      if (found === DEFERRED) return DEFERRED;
      if (!found.ok) return 'failed';
      if (found.value === undefined) return 'gone';
      const verdict = await ctx.use(passed(deps, input, found.value));
      if (verdict === DEFERRED) return DEFERRED;
      if (verdict) return 'cleared';
    }
    return 'failed';
  });
}

function attempt(deps: SessionDeps, input: ClearInput, again: boolean): Op<Attempt> {
  return op('clear-attempt')(async (ctx) => {
    const command = clearCommandOf(deps, input.slot);
    if (command === '') return 'gone';
    const ready = await ctx.use(settle(deps, input));
    if (ready !== 'idle') return ready;
    const found = await ctx.use(reply(deps, input, deps.core.agent(input.slot)));
    if (found === DEFERRED) return DEFERRED;
    if (!found.ok || found.value === undefined) return 'gone';
    const sent = await ctx.use(reply(deps, input, deps.core.send(input.slot, command)));
    if (sent === DEFERRED) return DEFERRED;
    if (!sent.ok) {
      if (sent.error.code === CORE_CODES.blocked && !again) {
        return ctx.use(attempt(deps, input, true));
      }
      return 'failed';
    }
    return ctx.use(checked(deps, input));
  });
}

function clearCommandOf(deps: SessionDeps, slot: string): string {
  const record = recordOf(deps, slot);
  return record === undefined ? '' : (deps.harnessOf(record.harness)?.clear.command ?? '');
}

function say(deps: SessionDeps, slot: string, event: string, detail: Record<string, string>): void {
  deps.log.event({ slot, event, detail });
}

function clearedMark(deps: SessionDeps, input: ClearInput): Op<ClearOutcome, StateError> {
  return op<{ errors: StateError }>('clear-mark')(async (ctx): Promise<ClearOutcome> => {
    deps.notices.delete(noticeKey(input.slot));
    await ctx.use(patchSession(deps, input.slot, { state: 'cleared', clearedAt: nowIso(deps) }));
    const record = recordOf(deps, input.slot);
    if (record?.terminal !== null && record !== undefined) {
      await ctx.use(setSummary(deps, record.slot, 'free'));
      const named = await ctx.use(
        tried(
          deps.core.label(record.slot, {
            [CORE_LABELS.where]: whereLabel(record.slot, record.model),
          }),
        ),
      );
      if (!named.ok) {
        deps.log.event({
          slot: input.slot,
          event: 'label-failed',
          detail: { code: named.error.code },
        });
      }
    }
    return 'cleared';
  });
}

function needsPerson(
  deps: SessionDeps,
  input: ClearInput,
  why: string,
): Op<ClearOutcome, StateError> {
  return op<{ errors: StateError }>('clear-needs-person')(async (ctx): Promise<ClearOutcome> => {
    await ctx.use(patchSession(deps, input.slot, { state: 'needs-person' }));
    await ctx.use(tellPerson(deps, input.slot, why));
    return 'needs-person';
  });
}

function restarted(deps: SessionDeps, input: ClearInput): Op<ClearOutcome, StateError> {
  return op<{ errors: StateError }>('clear-restarted')(async (ctx): Promise<ClearOutcome> => {
    const { next } = input;
    if (next !== undefined) {
      await ctx.use(patchSlot(deps.book, input.slot, (current) => ({ ...current, ...next })));
      await ctx.use(clearedMark(deps, input));
    }
    deps.log.event({
      slot: input.slot,
      event: 'session-restarted',
      detail: { reason: next === undefined ? 'clear-failed' : 'answer-changed' },
    });
    const record = recordOf(deps, input.slot);
    say(deps, input.slot, 'session-cleared', {
      command: record === undefined ? '' : (deps.harnessOf(record.harness)?.install.command ?? ''),
      how: 'restart',
    });
    return 'restarted';
  });
}

function lastResort(deps: SessionDeps, input: ClearInput): Op<ClearOutcome, StateError> {
  return op<{ errors: StateError }>('clear-last-resort')(async (ctx): Promise<ClearOutcome> => {
    const record = recordOf(deps, input.slot);
    if (record === undefined || record.terminal === null) return 'skipped';
    if (input.deadline !== undefined && deps.clock.now() >= input.deadline) return DEFERRED;
    const ended = await ctx.use(endHarness(deps, { target: input.slot, harness: record.harness }));
    if (!ended) return ctx.use(needsPerson(deps, input, 'the harness did not exit'));
    const started = await ctx.use(
      startSession(deps, {
        slot: input.slot,
        harness: (input.next ?? record).harness,
        model: (input.next ?? record).model,
        coreId: input.coreId,
      }),
    );
    return started.start === 'ready'
      ? ctx.use(restarted(deps, input))
      : ctx.use(needsPerson(deps, input, `the harness did not start again: ${started.why}`));
  });
}

function afterAttempts(
  deps: SessionDeps,
  input: ClearInput,
  outcome: Attempt,
): Op<ClearOutcome, StateError> {
  switch (outcome) {
    case 'cleared':
      say(deps, input.slot, 'session-cleared', {
        command: clearCommandOf(deps, input.slot),
        how: 'screen',
      });
      return clearedMark(deps, input);
    case 'waiting':
      return valueOp<ClearOutcome>('waiting');
    case DEFERRED:
      return valueOp<ClearOutcome>(DEFERRED);
    case 'gone':
    case 'failed':
      say(deps, input.slot, 'session-clear-failed', {
        command: clearCommandOf(deps, input.slot),
        reason: outcome === 'gone' ? 'the harness is gone' : 'the screen kept the run id',
      });
      return lastResort(deps, input);
    default:
      return outcome satisfies never;
  }
}

function transcribed(deps: SessionDeps, input: ClearInput): Op<void> {
  return op('clear-transcript')(async (ctx) => {
    const file = input.transcript;
    const key = `transcript:${input.slot}:${file ?? ''}`;
    if (file === undefined || deps.notices.has(key)) return;
    deps.notices.add(key);
    await ctx.use(saveTranscript(deps, input.slot, file));
  });
}

function ownershipOf(
  record: SlotRecord,
  input: ClearInput,
  sight: CoreSight,
): 'own' | 'foreign' | typeof DEFERRED {
  if (input.next !== undefined || record.session.state === 'lost') return 'foreign';
  if (startedHere(record, sight.id)) return 'own';
  return sight.unread ? DEFERRED : 'foreign';
}

export function clearSession(deps: SessionDeps, input: ClearInput): Op<ClearOutcome, StateError> {
  return op<{ errors: StateError }>('clear-session')(async (ctx): Promise<ClearOutcome> => {
    const record = recordOf(deps, input.slot);
    const state = record?.session.state;
    if (record === undefined || (state !== 'used' && state !== 'lost')) return 'skipped';
    if (deps.harnessOf(record.harness) === undefined) {
      return ctx.use(needsPerson(deps, input, unregisteredWhy(record.harness)));
    }
    await ctx.use(transcribed(deps, input));
    const sight = await ctx.use(liveCore(deps, input.coreId));
    const ownership = ownershipOf(record, input, sight);
    if (ownership === DEFERRED) return DEFERRED;
    if (ownership === 'foreign') return ctx.use(lastResort(deps, input));
    let outcome = await ctx.use(attempt(deps, input, false));
    if (outcome === 'failed') outcome = await ctx.use(attempt(deps, input, false));
    return ctx.use(afterAttempts(deps, input, outcome));
  });
}
