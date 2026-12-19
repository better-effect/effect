import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { lastLine, matchDialog, showsDialog } from './dialogs.ts';
import type { Dialog } from './dialogs.ts';
import { HERDR_CODES } from './errors.ts';
import type { HerdrError, StateError } from './errors.ts';
import type { Agent } from './ports.ts';
import {
  endHarness,
  liveServer,
  nowIso,
  patchSession,
  recordOf,
  setToken,
  startedHere,
} from './session-kit.ts';
import type { SessionDeps } from './session-kit.ts';
import { startInPane } from './session-start.ts';
import { patchSlot } from './state-cell.ts';
import type { ClearInput, ClearOutcome } from './steps.ts';
import { workspaceLabel } from './slots.ts';
import type { Tried } from './try-op.ts';
import { tried, valueOp } from './try-op.ts';

export const CLEAR_IDLE_MS = 60_000;
export const CLEAR_CHECK_MS = 5_000;
export const CLEAR_POLL_MS = 3_000;
export const ESC_WAIT_MS = 10_000;
export const RUN_ID_WORDS = 'Work order ';

const DEFERRED = 'deferred' as const;
const SCREEN = 'visible';

type Reply<A> = Tried<A, HerdrError> | typeof DEFERRED;
type Settled = 'idle' | 'gone' | 'waiting' | typeof DEFERRED;
type Attempt = 'cleared' | 'gone' | 'failed' | 'waiting' | typeof DEFERRED;

function noticeKey(slot: string): string {
  return `clear:${slot}`;
}

function reply<A>(deps: SessionDeps, input: ClearInput, source: Op<A, HerdrError>): Op<Reply<A>> {
  return op('clear-call')(async (ctx) => {
    if (input.deadline !== undefined && deps.clock.now() >= input.deadline) return DEFERRED;
    const result = await ctx.use(tried(source));
    if (result.ok) return result;
    const quiet =
      result.error.code === HERDR_CODES.noAnswer || result.error.code === HERDR_CODES.notInstalled;
    if (!quiet) return result;
    deps.log.event({
      slot: input.slot,
      event: 'clear-deferred',
      detail: { code: result.error.code },
    });
    return DEFERRED;
  });
}

function notify(deps: SessionDeps, slot: string, body: string): Op<void> {
  return op('clear-notify')(async (ctx) => {
    await ctx.use(tried(deps.herdr.notify(`agent-director: ${slot} waits for you`, body)));
  });
}

function waitForPerson(deps: SessionDeps, input: ClearInput, screen: string): Op<void> {
  return op('clear-wait-for-person')(async (ctx) => {
    const key = noticeKey(input.slot);
    if (deps.notices.has(key)) return;
    deps.notices.add(key);
    await ctx.use(notify(deps, input.slot, lastLine(screen)));
  });
}

function dialogOf(deps: SessionDeps, slot: string, screen: string): Dialog | undefined {
  const record = recordOf(deps, slot);
  return record === undefined ? undefined : matchDialog(screen, record.harness, 'run');
}

function blockedScreen(
  deps: SessionDeps,
  input: ClearInput,
  agent: Agent,
  answered: boolean,
): Op<'idle' | 'answered' | 'waiting' | typeof DEFERRED> {
  return op('clear-blocked-screen')(async (ctx) => {
    const read = await ctx.use(reply(deps, input, deps.herdr.read(input.slot, SCREEN)));
    if (read === DEFERRED) return DEFERRED;
    const screen = read.ok ? read.value : '';
    if (agent.status !== 'blocked' && !showsDialog(screen)) return 'idle';
    const dialog = answered ? undefined : dialogOf(deps, input.slot, screen);
    if (dialog === undefined) {
      await ctx.use(waitForPerson(deps, input, screen));
      return 'waiting';
    }
    const sent = await ctx.use(reply(deps, input, deps.herdr.sendKeys(input.slot, dialog.keys)));
    return sent === DEFERRED ? DEFERRED : 'answered';
  });
}

type Beat = Settled | 'wait' | 'unknown' | 'answered';

function observe(deps: SessionDeps, input: ClearInput, answered: boolean): Op<Beat> {
  return op('clear-observe')(async (ctx) => {
    const found = await ctx.use(reply(deps, input, deps.herdr.agent(input.slot)));
    if (found === DEFERRED) return DEFERRED;
    const agent = found.ok ? found.value : undefined;
    if (agent === undefined) return 'gone';
    if (agent.status === 'working') return 'wait';
    if (agent.status === 'unknown') return 'unknown';
    return ctx.use(blockedScreen(deps, input, agent, answered));
  });
}

function press(deps: SessionDeps, input: ClearInput): Op<typeof DEFERRED | 'pressed'> {
  return op('clear-press-escape')(async (ctx) => {
    const sent = await ctx.use(reply(deps, input, deps.herdr.sendKeys(input.slot, ['esc'])));
    if (sent === DEFERRED) return DEFERRED;
    await deps.clock.sleep(ESC_WAIT_MS, { signal: ctx.signal });
    return 'pressed';
  });
}

function unreadable(deps: SessionDeps, input: ClearInput): Op<'waiting' | typeof DEFERRED> {
  return op('clear-unreadable')(async (ctx) => {
    const read = await ctx.use(reply(deps, input, deps.herdr.read(input.slot, SCREEN)));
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

function passed(
  deps: SessionDeps,
  input: ClearInput,
  before: string | undefined,
  now: Agent,
): Op<boolean | typeof DEFERRED> {
  return op('clear-passed')(async (ctx) => {
    if (before !== undefined && now.sessionRef !== undefined) return now.sessionRef !== before;
    if (now.status !== 'idle' && now.status !== 'done') return false;
    const read = await ctx.use(reply(deps, input, deps.herdr.read(input.slot, SCREEN)));
    if (read === DEFERRED) return DEFERRED;
    return read.ok && !read.value.includes(input.proofText ?? RUN_ID_WORDS);
  });
}

function checked(deps: SessionDeps, input: ClearInput, before: string | undefined): Op<Attempt> {
  return op('clear-check')(async (ctx) => {
    for (let round = 0; round < 2; round += 1) {
      await deps.clock.sleep(CLEAR_CHECK_MS, { signal: ctx.signal });
      const found = await ctx.use(reply(deps, input, deps.herdr.agent(input.slot)));
      if (found === DEFERRED) return DEFERRED;
      if (!found.ok) return 'failed';
      if (found.value === undefined) return 'gone';
      const verdict = await ctx.use(passed(deps, input, before, found.value));
      if (verdict === DEFERRED) return DEFERRED;
      if (verdict) return 'cleared';
    }
    return 'failed';
  });
}

function attempt(deps: SessionDeps, input: ClearInput, again: boolean): Op<Attempt> {
  return op('clear-attempt')(async (ctx) => {
    const record = recordOf(deps, input.slot);
    if (record === undefined) return 'gone';
    const ready = await ctx.use(settle(deps, input));
    if (ready !== 'idle') return ready;
    const found = await ctx.use(reply(deps, input, deps.herdr.agent(input.slot)));
    if (found === DEFERRED) return DEFERRED;
    if (!found.ok || found.value === undefined) return 'gone';
    const before = found.value.sessionRef;
    const sent = await ctx.use(
      reply(
        deps,
        input,
        deps.herdr.prompt(input.slot, deps.harnessOf(record.harness).clearCommand),
      ),
    );
    if (sent === DEFERRED) return DEFERRED;
    if (!sent.ok) {
      if (sent.error.code === HERDR_CODES.blocked && !again) {
        return ctx.use(attempt(deps, input, true));
      }
      return 'failed';
    }
    return ctx.use(checked(deps, input, before));
  });
}

function clearedMark(deps: SessionDeps, input: ClearInput): Op<ClearOutcome, StateError> {
  return op<{ errors: StateError }>('clear-mark')(async (ctx): Promise<ClearOutcome> => {
    deps.notices.delete(noticeKey(input.slot));
    const found = await ctx.use(tried(deps.herdr.agent(input.slot)));
    const ref = found.ok ? found.value?.sessionRef : undefined;
    await ctx.use(
      patchSession(deps, input.slot, {
        state: 'cleared',
        sessionRef: ref ?? null,
        clearedAt: nowIso(deps),
      }),
    );
    const record = recordOf(deps, input.slot);
    if (record?.herdr !== null && record !== undefined) {
      await ctx.use(setToken(deps, record.herdr.paneId, 'free'));
      const named = await ctx.use(
        tried(
          deps.herdr.renameWorkspace(
            record.herdr.workspaceId,
            workspaceLabel(record.slot, record.model),
          ),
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
    await ctx.use(notify(deps, input.slot, why));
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
    return 'restarted';
  });
}

function lastResort(deps: SessionDeps, input: ClearInput): Op<ClearOutcome, StateError> {
  return op<{ errors: StateError }>('clear-last-resort')(async (ctx): Promise<ClearOutcome> => {
    const record = recordOf(deps, input.slot);
    if (record === undefined || record.herdr === null) return 'skipped';
    if (input.deadline !== undefined && deps.clock.now() >= input.deadline) return DEFERRED;
    const ended = await ctx.use(endHarness(deps, { target: input.slot, harness: record.harness }));
    if (!ended) return ctx.use(needsPerson(deps, input, 'the harness did not exit'));
    const started = await ctx.use(
      startInPane(deps, {
        slot: input.slot,
        harness: (input.next ?? record).harness,
        model: (input.next ?? record).model,
        paneId: record.herdr.paneId,
        serverId: input.serverId,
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
      return clearedMark(deps, input);
    case 'waiting':
      return valueOp<ClearOutcome>('waiting');
    case DEFERRED:
      return valueOp<ClearOutcome>(DEFERRED);
    case 'gone':
    case 'failed':
      return lastResort(deps, input);
    default:
      return outcome satisfies never;
  }
}

export function clearSession(deps: SessionDeps, input: ClearInput): Op<ClearOutcome, StateError> {
  return op<{ errors: StateError }>('clear-session')(async (ctx): Promise<ClearOutcome> => {
    const record = recordOf(deps, input.slot);
    const state = record?.session.state;
    if (record === undefined || (state !== 'used' && state !== 'lost')) return 'skipped';
    const server = await ctx.use(liveServer(deps));
    if (input.next !== undefined || state === 'lost' || !startedHere(record, server)) {
      return ctx.use(lastResort(deps, input));
    }
    let outcome = await ctx.use(attempt(deps, input, false));
    if (outcome === 'failed') outcome = await ctx.use(attempt(deps, input, false));
    return ctx.use(afterAttempts(deps, input, outcome));
  });
}
