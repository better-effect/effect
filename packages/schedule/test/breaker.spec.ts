import { ok, run } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { asOp, callWith } from '../../kernel/test/support/call.ts';
import { defectOf, failureOf, reasonOf } from '../../kernel/test/support/ops.ts';
import { BREAKER_DEFAULTS, CircuitOpen, breaker, retry } from '../src/index.ts';
import {
  OPEN,
  TRIAL_MS,
  abortMidway,
  bad,
  call,
  gated,
  good,
  ignoresAbort,
  pastOpen,
  together,
  trip,
  untilAborted,
} from './support/breaker.ts';
import type { Target } from './support/breaker.ts';
import { blow, failWith, flush, scripted, succeed, throwNow } from './support/ops.ts';

describe('schedule/breaker', () => {
  it('[BRK-01] five failures in a row open it and the sixth call does not run the op', async () => {
    const clock = fakeClock();
    const failing = bad();
    const target = breaker()(failing.op);
    await trip(target, clock);
    expect(failing.runs()).toBe(5);
    expect(await call(target, clock)).toBe(OPEN);
    expect(failing.runs()).toBe(5);
  });

  it('[BRK-02] a defect counts and passes through unchanged', async () => {
    const clock = fakeClock();
    const boom = new Error('boom');
    const broken = scripted(() => blow(boom));
    const target = breaker({ failureThreshold: 3 })(broken.op);
    for (let i = 0; i < 3; i += 1) {
      expect(defectOf(await run(target, {}, { clock }))).toBe(boom);
    }
    expect(await call(target, clock)).toBe(OPEN);
    expect(broken.runs()).toBe(3);
  });

  it('[BRK-03] parallel calls after the open time run one trial and the others get retryAfter 0', async () => {
    const clock = fakeClock();
    const guard = await pastOpen(clock);
    const trial = good(TRIAL_MS);
    expect(await together(guard(trial.op), clock, 3)).toStrictEqual(['ok', 0, 0]);
    expect(trial.runs()).toBe(1);
  });

  it('[BRK-04] an aborted trial gives its slot back and keeps its reason', async () => {
    const clock = fakeClock();
    const guard = await pastOpen(clock);
    const reason = new Error('gone');
    expect(reasonOf(await abortMidway(guard(untilAborted()), clock, reason))).toBe(reason);
    expect(await together(guard(good(TRIAL_MS).op), clock, 2)).toStrictEqual(['ok', 0]);
  });

  it('[BRK-05] a trial that never ends frees its slot after the trial limit', async () => {
    for (const [open, limit] of [
      [1000, 30_000],
      [60_000, 60_000],
    ] as const) {
      const clock = fakeClock();
      const guard = await pastOpen(clock, { open });
      const hanging = call(guard(good(limit * 3).op), clock);
      await flush();
      await clock.advance(limit - 1);
      expect(await call(guard(good().op), clock)).toBe(0);
      await clock.advance(1);
      expect(await call(guard(good().op), clock)).toBe('ok');
      await clock.advance(limit * 2);
      expect(await hanging).toBe('ok');
    }
  });

  it('[BRK-06] a late failure of an older period changes nothing', async () => {
    const clock = fakeClock();
    const guard = breaker({ failureThreshold: 1 });
    const duringTrial = call(guard(bad(OPEN + 10).op), clock);
    const afterTrial = call(guard(bad(OPEN + 30).op), clock);
    await flush();
    await trip(guard(bad().op), clock, 1);
    await clock.advance(OPEN);
    const trial = call(guard(good(20).op), clock);
    await flush();
    await clock.advance(10);
    expect(await duringTrial).toBe('failure');
    expect(await call(guard(good().op), clock)).toBe(0);
    await clock.advance(10);
    expect(await trial).toBe('ok');
    await clock.advance(10);
    expect(await afterTrial).toBe('failure');
    expect(await call(guard(good().op), clock)).toBe('ok');
  });

  it('[BRK-48] a late success of an older period changes nothing', async () => {
    const clock = fakeClock();
    const guard = breaker({ failureThreshold: 2 });
    const whileOpen = gated();
    const whileClosed = gated();
    const first = call(guard(whileOpen.op), clock);
    const second = call(guard(whileClosed.op), clock);
    await flush();
    await trip(guard(bad().op), clock, 2);
    whileOpen.end('ok');
    expect(await first).toBe('ok');
    expect(await call(guard(good().op), clock)).toBe(OPEN);
    await clock.advance(OPEN);
    expect(await call(guard(good().op), clock)).toBe('ok');
    await trip(guard(bad().op), clock, 1);
    whileClosed.end('ok');
    expect(await second).toBe('ok');
    await trip(guard(bad().op), clock, 1);
    expect(await call(guard(good().op), clock)).toBe(OPEN);
  });

  it('[BRK-11] retry waits the retryAfter of a CircuitOpen', async () => {
    const clock = fakeClock();
    const flaky = scripted((attempt) => (attempt === 1 ? failWith('x') : succeed('done')));
    const guarded = breaker({ failureThreshold: 1, open: 45_000 })(flaky.op);
    const pending = run(retry(guarded, { times: 2 }), {}, { clock });
    await flush();
    expect(clock.pending()).toStrictEqual([45_000]);
    expect(flaky.runs()).toBe(1);
    await clock.advance(45_000);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(flaky.runs()).toBe(2);
  });

  it('[BRK-12] a signal that is already aborted ends the call before the op', async () => {
    const clock = fakeClock();
    const guard = breaker({ failureThreshold: 2 });
    const unused = ignoresAbort();
    const reason = new Error('gone');
    const signal = AbortSignal.abort(reason);
    await trip(guard(bad().op), clock, 1);
    expect(reasonOf(await run(guard(unused.op), {}, { clock, signal }))).toBe(reason);
    expect(unused.runs()).toBe(0);
    await trip(guard(bad().op), clock, 1);
    expect(await call(guard(unused.op), clock)).toBe(OPEN);
    expect(reasonOf(await run(guard(unused.op), {}, { clock, signal }))).toBe(reason);
    expect(unused.runs()).toBe(0);
    expect(clock.now()).toBe(0);
  });

  it('[BRK-15] a slow trial that lost its slot still closes the breaker', async () => {
    const clock = fakeClock();
    const guard = await pastOpen(clock);
    const slow = call(guard(good(OPEN + 10).op), clock);
    await flush();
    await clock.advance(OPEN);
    const second = call(guard(good(OPEN).op), clock);
    await flush();
    expect(await call(guard(good().op), clock)).toBe(0);
    await clock.advance(10);
    expect(await slow).toBe('ok');
    expect(await call(guard(good().op), clock)).toBe('ok');
    await clock.advance(OPEN);
    expect(await second).toBe('ok');
  });

  it('[BRK-17] a success resets the failure streak', async () => {
    const clock = fakeClock();
    const guard = breaker();
    const failing = bad();
    await trip(guard(failing.op), clock, 4);
    expect(await call(guard(good().op), clock)).toBe('ok');
    await trip(guard(failing.op), clock, 5);
    expect(await call(guard(failing.op), clock)).toBe(OPEN);
    expect(failing.runs()).toBe(9);
  });

  it('[BRK-18] an abort while closed neither counts nor resets the streak', async () => {
    const clock = fakeClock();
    const guard = breaker();
    const reason = new Error('gone');
    await trip(guard(bad().op), clock, 3);
    expect(reasonOf(await abortMidway(guard(untilAborted()), clock, reason))).toBe(reason);
    await trip(guard(bad().op), clock, 2);
    expect(await call(guard(good().op), clock)).toBe(OPEN);
  });

  it('[BRK-19] a failed trial reopens it for a fresh open period', async () => {
    const clock = fakeClock();
    const guard = await pastOpen(clock);
    expect(await together(guard(bad(TRIAL_MS).op), clock, 1)).toStrictEqual(['failure']);
    expect(await call(guard(good().op), clock)).toBe(OPEN);
    await clock.advance(OPEN - 1);
    expect(await call(guard(good().op), clock)).toBe(1);
    await clock.advance(1);
    expect(await call(guard(good().op), clock)).toBe('ok');
  });

  it('[BRK-20] halfOpenTrials 3 closes it only after three successes', async () => {
    const clock = fakeClock();
    const parallel = await pastOpen(clock, { halfOpenTrials: 3 });
    const slow = good(TRIAL_MS);
    expect(await together(parallel(slow.op), clock, 4)).toStrictEqual(['ok', 'ok', 'ok', 0]);
    expect(await together(parallel(slow.op), clock, 4)).toStrictEqual(['ok', 'ok', 'ok', 'ok']);
    const oneByOne = await pastOpen(clock, { halfOpenTrials: 3 });
    expect(await call(oneByOne(good().op), clock)).toBe('ok');
    expect(await call(oneByOne(good().op), clock)).toBe('ok');
    expect(await together(oneByOne(slow.op), clock, 2)).toStrictEqual(['ok', 0]);
    expect(await together(oneByOne(slow.op), clock, 2)).toStrictEqual(['ok', 'ok']);
  });

  it('[BRK-21] halfOpenTrials 3 reopens it at the first failed trial', async () => {
    const clock = fakeClock();
    const guard = await pastOpen(clock, { halfOpenTrials: 3 });
    expect(await call(guard(good().op), clock)).toBe('ok');
    expect(await call(guard(good().op), clock)).toBe('ok');
    await trip(guard(bad().op), clock, 1);
    expect(await call(guard(good().op), clock)).toBe(OPEN);
    const boom = { name: 'Boom' };
    const endings: readonly (readonly [Target, Result<never, unknown>])[] = [
      [scripted(() => failWith(boom)).op, { kind: 'failure', error: boom }],
      [scripted(() => blow(boom)).op, { kind: 'defect', defect: boom }],
    ];
    for (const [failing, ending] of endings) {
      const parallel = await pastOpen(clock, { halfOpenTrials: 3 });
      const older = gated();
      const pending = call(parallel(older.op), clock);
      await flush();
      const result = await run(parallel(failing), {}, { clock });
      expect(result).toStrictEqual(ending);
      expect(result.kind === 'defect' ? result.defect : failureOf(result)).toBe(boom);
      expect(await call(parallel(good().op), clock)).toBe(OPEN);
      await clock.advance(100);
      older.end('ok');
      expect(await pending).toBe('ok');
      expect(await call(parallel(good().op), clock)).toBe(OPEN - 100);
    }
  });

  it('[BRK-22] retryAfter is the time left, rounded up to whole milliseconds', async () => {
    const clock = fakeClock();
    const guard = breaker({ failureThreshold: 1, open: 1000.5 });
    await trip(guard(bad().op), clock, 1);
    const target = guard(good().op);
    expect(await call(target, clock)).toBe(1001);
    await clock.advance(250);
    expect(await call(target, clock)).toBe(751);
    await clock.advance(750.25);
    expect(await call(target, clock)).toBe(1);
    await clock.advance(0.25);
    expect(await call(target, clock)).toBe('ok');
  });

  it('[BRK-23] CircuitOpen is flat: name, retryAfter and message, with no key when there is no store', async () => {
    const clock = fakeClock();
    const target = breaker({ failureThreshold: 1, open: 1200 })(bad().op);
    await trip(target, clock, 1);
    const error = failureOf(await run(target, {}, { clock }));
    if (!(error instanceof CircuitOpen)) return throwNow(new Error('expected a CircuitOpen'));
    expect(error.message).toBe('circuit is open, retry in 1200 ms');
    expect('key' in error).toBe(false);
    expect(error.toJSON()).toStrictEqual({
      name: 'CircuitOpen',
      retryAfter: 1200,
      message: 'circuit is open, retry in 1200 ms',
    });
  });

  it('[BRK-24] two breaker values with no store keep separate state', async () => {
    const clock = fakeClock();
    const first = breaker({ failureThreshold: 2 });
    const second = breaker({ failureThreshold: 2 });
    const shared = good();
    await trip(first(bad().op), clock, 2);
    expect(await call(second(shared.op), clock)).toBe('ok');
    expect(await call(first(shared.op), clock)).toBe(OPEN);
    expect(shared.runs()).toBe(1);
  });

  it('[BRK-25] one breaker value shares its state across the ops that it wraps', async () => {
    const clock = fakeClock();
    const guard = breaker({ failureThreshold: 2 });
    await trip(guard(bad().op), clock, 1);
    await trip(guard(bad().op), clock, 1);
    const other = good();
    expect(await call(guard(other.op), clock)).toBe(OPEN);
    expect(other.runs()).toBe(0);
  });

  it('[BRK-26] BREAKER_DEFAULTS is 5, 30000 and 1, and breaker() uses it', async () => {
    expect(BREAKER_DEFAULTS).toStrictEqual({
      failureThreshold: 5,
      open: 30_000,
      halfOpenTrials: 1,
    });
    expect(Object.isFrozen(BREAKER_DEFAULTS)).toBe(true);
    const clock = fakeClock();
    const guard = breaker();
    await trip(guard(bad().op), clock, 5);
    expect(await call(guard(good().op), clock)).toBe(30_000);
    await clock.advance(29_999);
    expect(await call(guard(good().op), clock)).toBe(1);
    await clock.advance(1);
    expect(await together(guard(good(TRIAL_MS).op), clock, 2)).toStrictEqual(['ok', 0]);
  });

  it('[BRK-27] the failure that opens it is returned as the same object', async () => {
    const clock = fakeClock();
    const errors = [{ name: 'First' }, { name: 'Second' }];
    const failing = scripted((attempt) => failWith(errors[attempt - 1]));
    const target = breaker({ failureThreshold: 2 })(failing.op);
    expect(failureOf(await run(target, {}, { clock }))).toBe(errors[0]);
    expect(failureOf(await run(target, {}, { clock }))).toBe(errors[1]);
    expect(await call(target, clock)).toBe(OPEN);
  });

  it('[BRK-28] an open time of 0 still runs one trial at a time', async () => {
    const clock = fakeClock();
    const guard = await pastOpen(clock, { failureThreshold: 1, open: 0 });
    const hanging = call(guard(good(OPEN * 2).op), clock);
    await flush();
    expect(await call(guard(good().op), clock)).toBe(0);
    await clock.advance(OPEN - 1);
    expect(await call(guard(good().op), clock)).toBe(0);
    await clock.advance(1);
    expect(await call(guard(good().op), clock)).toBe('ok');
    await clock.advance(OPEN);
    expect(await hanging).toBe('ok');
  });

  it('[BRK-49] a returned defect and an unreadable result count, and a returned abort does not', async () => {
    const clock = fakeClock();
    const guard = breaker({ failureThreshold: 2 });
    const boom = new Error('boom');
    const aborted: Result<number, never> = { kind: 'aborted', reason: 'halt' };
    const defect: Result<number, never> = { kind: 'defect', defect: boom };
    const unreadable: Result<number, never> = Object.defineProperty(
      { kind: 'ok' as const, value: 1 },
      'kind',
      { get: () => throwNow(boom) },
    );
    const returning =
      (result: Result<number, never>): Op<number> =>
      async () =>
        Promise.resolve(result);
    expect(await callWith(guard(returning(defect)), { clock })).toBe(defect);
    expect(await callWith(guard(returning(aborted)), { clock })).toBe(aborted);
    await expect(callWith(guard(returning(unreadable)), { clock })).rejects.toBe(boom);
    expect(await call(guard(good().op), clock)).toBe(OPEN);
  });

  it('[BRK-50] [regression] the op gets the deps and the context of the call', async () => {
    const clock = fakeClock();
    const seen: unknown[] = [];
    const readsBoth = asOp<string, never, { readonly db: string }>(async (options) => {
      const db = options?.deps?.db ?? 'missing';
      seen.push(db, options?.attempt, options?.clock);
      return Promise.resolve(ok(db));
    });
    const result = await callWith(breaker()(readsBoth), {
      deps: { db: 'main' },
      clock,
      attempt: 7,
    });
    expect(result).toStrictEqual({ kind: 'ok', value: 'main' });
    expect(seen).toStrictEqual(['main', 7, clock]);
  });

  it('[BRK-267-1] [regression] an invalid attempt of the caller ends the call before the op and does not count', async () => {
    const clock = fakeClock();
    const unused = ignoresAbort();
    const target = breaker({ failureThreshold: 1 })(unused.op);
    const outcome = await run(target, {}, { clock, attempt: 0 });
    expect(defectOf(outcome)).toStrictEqual(
      new RangeError('attempt must be a whole number of 1 or more'),
    );
    expect(unused.runs()).toBe(0);
    expect(await call(target, clock)).toBe('ok');
    expect(unused.runs()).toBe(1);
  });
});
