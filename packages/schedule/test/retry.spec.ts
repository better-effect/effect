import { op, run, NamedError } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import { typeOnly } from './support/expect-type.ts';
import {
  blow,
  driven,
  failWith,
  flush,
  scripted,
  sequence,
  succeed,
  throwNow,
} from './support/ops.ts';

const LONG_RUN_TIMEOUT_MS = 20_000;
const REAL_SLEEP_SLACK_MS = 1;

interface Fail {
  readonly name: 'Fail';
  readonly n: number;
}
function fail(n: number): Fail {
  return { name: 'Fail', n };
}

interface Throttled {
  readonly name: 'Throttled';
  readonly retryAfter: unknown;
}
function throttled(retryAfter: unknown): Throttled {
  return { name: 'Throttled', retryAfter };
}

class SourceDown extends NamedError('SourceDown') {}
class Busy extends NamedError('Busy') {}
class Other extends NamedError('Other') {}
type Tagged3 = SourceDown | Busy | Other;

const pause = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** The shape the old record types and the new one both satisfy, so this spec names no type of `src`. */
interface Seen {
  readonly attempt: number;
  readonly elapsed: number;
  readonly startedAt?: number;
  readonly error?: unknown;
  readonly value?: unknown;
  random(): number;
}

/** Projects a decision record to its comparable parts (the random source is checked on its own). */
function project(info: Seen): Record<string, unknown> {
  return 'error' in info
    ? { attempt: info.attempt, elapsed: info.elapsed, error: info.error }
    : { attempt: info.attempt, elapsed: info.elapsed, value: info.value };
}

describe('schedule/retry', () => {
  it('[B-Effect-coreconc01-39] success on the first try runs the op once', async () => {
    const s = scripted(sequence([succeed(7)]));
    const outcome = await run(retry(s.op, { times: 10000 }));
    expect(outcome).toEqual({ kind: 'ok', value: 7 });
    expect(s.runs()).toBe(1);
  });

  it('[B-Effect-coreconc01-41] times counts retries, so 3 gives 4 attempts', async () => {
    const clock = fakeClock();
    const s = scripted<never, Fail>((attempt) => failWith(fail(attempt)));
    const outcome = await driven(clock, run(retry(s.op, { times: 3, delay: 0 }), {}, { clock }));
    expect(s.runs()).toBe(4);
    expect(outcome).toEqual({ kind: 'failure', error: fail(4) });
  });

  it('[s2-only] times zero means a single attempt', async () => {
    const s = scripted(sequence([failWith(fail(1))]));
    const outcome = await run(retry(s.op, { times: 0 }));
    expect(s.runs()).toBe(1);
    expect(outcome).toEqual({ kind: 'failure', error: fail(1) });
  });

  it('[s2-only] invalid times is rejected before running', () => {
    const s = scripted(sequence([failWith(fail(1))]));
    expect(() => retry(s.op, { times: -1 })).toThrow(RangeError);
    expect(() => retry(s.op, { times: Number.NaN })).toThrow(RangeError);
    expect(() => retry(s.op, { times: 1.5 })).toThrow(RangeError);
    expect(s.runs()).toBe(0);
  });

  it('[B-Effect-coreconc01-40] a failure predicate decides what to retry, up to the count limit', async () => {
    const plan = (attempt: number) =>
      attempt <= 10 ? failWith({ name: 'N' as const, n: 10 - attempt }) : succeed('done');
    const decide = (e: { readonly n: number }): boolean => e.n > 0;
    const clock = fakeClock();

    const open = scripted(plan);
    const first = await driven(
      clock,
      run(retry(open.op, { retryOnError: decide, policy: () => 0 }), {}, { clock }),
    );
    expect(open.runs()).toBe(10);
    expect(first).toEqual({ kind: 'failure', error: { name: 'N', n: 0 } });

    const capped = scripted(plan);
    const second = await driven(
      clock,
      run(retry(capped.op, { retryOnError: decide, times: 3, policy: () => 0 }), {}, { clock }),
    );
    expect(capped.runs()).toBe(4);
    expect(second).toEqual({ kind: 'failure', error: { name: 'N', n: 6 } });

    const asynchronous = scripted(plan);
    const third = await driven(
      clock,
      run(
        retry(asynchronous.op, {
          retryOnError: (e) => Promise.resolve(decide(e)),
          policy: () => 0,
        }),
        {},
        { clock },
      ),
    );
    expect(asynchronous.runs()).toBe(10);
    expect(third).toEqual({ kind: 'failure', error: { name: 'N', n: 0 } });
  });

  it('[B-Stream-coreconc04-59] tag filters retry only the named failures and cleanup finishes first', async () => {
    const attemptOp = (
      log: string[],
      plan: (n: number) => Tagged3 | undefined,
    ): Op<string, Tagged3> => {
      let started = 0;
      return op<{ errors: Tagged3 }>('attemptOp')(async (ctx) => {
        started += 1;
        const n = started;
        log.push(`start ${String(n)}`);
        try {
          const failure = plan(n);
          if (failure !== undefined) return ctx.fail(failure);
          return 'fine';
        } finally {
          await pause();
          log.push(`cleanup ${String(n)}`);
        }
      });
    };

    const log: string[] = [];
    const down = attemptOp(log, (n) => (n <= 2 ? new SourceDown() : undefined));
    const done = await run(retry(down, { times: 5, retryOnError: 'SourceDown' }));
    expect(done).toEqual({ kind: 'ok', value: 'fine' });
    expect(log).toEqual(['start 1', 'cleanup 1', 'start 2', 'cleanup 2', 'start 3', 'cleanup 3']);

    const busyLog: string[] = [];
    const busy = attemptOp(busyLog, (n) => (n === 1 ? new Busy() : undefined));
    const viaList = await run(retry(busy, { times: 5, retryOnError: ['SourceDown', 'Busy'] }));
    expect(viaList).toEqual({ kind: 'ok', value: 'fine' });
    expect(busyLog.filter((line) => line.startsWith('start'))).toHaveLength(2);

    const otherLog: string[] = [];
    const other = attemptOp(otherLog, () => new Other());
    const stopped = await run(retry(other, { times: 5, retryOnError: 'SourceDown' }));
    expect(stopped.kind).toBe('failure');
    expect(stopped.kind === 'failure' && stopped.error.name).toBe('Other');
    expect(otherLog.filter((line) => line.startsWith('start'))).toHaveLength(1);
  });

  it('[B-Effect-coreconc01-42] a throwing predicate is a defect', async () => {
    const boom = new Error('predicate boom');
    const failing = scripted(sequence([failWith(fail(1))]));
    const thrown = await run(retry(failing.op, { times: 3, retryOnError: () => throwNow(boom) }));
    expect(failing.runs()).toBe(1);
    expect(thrown).toEqual({ kind: 'defect', defect: boom });
    expect(thrown.kind === 'defect' && thrown.defect).toBe(boom);

    const rejecting = scripted(sequence([failWith(fail(1))]));
    const rejected = await run(
      retry(rejecting.op, {
        times: 3,
        retryOnError: () => Promise.reject(boom),
      }),
    );
    expect(rejecting.runs()).toBe(1);
    expect(rejected.kind === 'defect' && rejected.defect).toBe(boom);

    const valueBoom = new Error('value predicate boom');
    const succeeding = scripted(sequence([succeed(1)]));
    const onValue = await run(
      retry(succeeding.op, { times: 3, retryIf: () => throwNow(valueBoom) }),
    );
    expect(succeeding.runs()).toBe(1);
    expect(onValue.kind === 'defect' && onValue.defect).toBe(valueBoom);
  });

  it('[B-Effect-coreconc01-38] defects are never retried', async () => {
    const kaboom = new Error('kaboom');
    const crashing = scripted(sequence([blow(kaboom)]));
    const outcome = await run(retry(crashing.op, { times: 5 }));
    expect(crashing.runs()).toBe(1);
    expect(outcome.kind === 'defect' && outcome.defect).toBe(kaboom);

    const cleanupError = new Error('cleanup failed');
    const typed = fail(1);
    let started = 0;
    const leaky = op<{ errors: Fail }>('leaky')(async (ctx) => {
      started += 1;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the guard exists for its dispose
      await using _guard = {
        [Symbol.asyncDispose]: () => {
          throw cleanupError;
        },
      };
      return ctx.fail(typed);
    });
    const second = await run(retry(leaky, { times: 5 }));
    expect(started).toBe(1);
    expect(second.kind).toBe('defect');
    expect(second.kind === 'defect' && second.defect).toBe(cleanupError);
    expect(second.kind === 'defect' ? second.errors : undefined).toEqual([typed]);
  });

  it('[B-Schedule-coreconc03-04] one retry with a fixed delay waits exactly that delay', async () => {
    const clock = fakeClock();
    const s = scripted(sequence([failWith(fail(1))]));
    const pending = run(retry(s.op, { times: 1, delay: 1000 }), {}, { clock });
    await flush();
    expect(s.runs()).toBe(1);
    expect(clock.pending).toEqual([1000]);
    await clock.advance(999);
    expect(s.runs()).toBe(1);
    await clock.advance(1);
    expect(s.runs()).toBe(2);
    expect(await pending).toEqual({ kind: 'failure', error: fail(1) });
    expect(clock.pending).toEqual([]);
  });

  it('[B-Schedule-coreconc03-02] [regression] policy and onAttempt receive a full decision record', async () => {
    const F1 = fail(1);
    const F2 = fail(2);
    const F3 = fail(3);
    const clock = fakeClock();
    const randomSource = (): number => 0.42;
    const s = scripted<never, Fail>((attempt) => failWith([F1, F2, F3][attempt - 1] ?? F3));
    const records: Seen[] = [];
    const seen: Seen[] = [];
    const pending = run(
      retry(s.op, {
        times: 2,
        policy: (info) => {
          records.push(info);
          return 250;
        },
        onAttempt: (info) => {
          seen.push(info);
        },
      }),
      {},
      { clock, random: randomSource },
    );
    await flush();
    await clock.advance(250);
    await clock.advance(250);
    expect(await pending).toEqual({ kind: 'failure', error: F3 });
    expect(records.map(project)).toEqual([
      { attempt: 1, elapsed: 0, error: F1 },
      { attempt: 2, elapsed: 250, error: F2 },
    ]);
    for (const record of records) expect(record.random()).toBe(0.42);
    expect(seen.map(project)).toEqual(records.map(project));

    const valueClock = fakeClock();
    const values = scripted(sequence([succeed('first'), succeed('second')]));
    const valueRecords: Seen[] = [];
    const valuePending = run(
      retry(values.op, {
        times: 1,
        retryIf: (value) => value === 'first',
        policy: (info) => {
          valueRecords.push(info);
          return 5;
        },
      }),
      {},
      { clock: valueClock },
    );
    await flush();
    await valueClock.advance(5);
    expect(await valuePending).toEqual({ kind: 'ok', value: 'second' });
    expect(valueRecords.map(project)).toEqual([{ attempt: 1, elapsed: 0, value: 'first' }]);
    expect('error' in (valueRecords[0] ?? {})).toBe(false);
  });

  it('[schedule-policy-info:1] startedAt is the clock reading when the first run starts and does not move', async () => {
    const clock = fakeClock({ now: 5_000 });
    let release = (): void => {
      throw new Error('the gate is not ready');
    };
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started = 0;
    const gated = op<{ errors: Fail }>('gated')(async (ctx) => {
      started += 1;
      const attempt = started;
      if (attempt === 1) await gate;
      return ctx.fail(fail(attempt));
    });
    const records: Seen[] = [];
    const policy = (info: Seen): number => {
      records.push(info);
      return 250;
    };
    const pending = run(retry(gated, { times: 2, policy }), {}, { clock });
    await flush();
    await clock.advance(40);
    release();
    await flush();
    await clock.advance(250);
    await clock.advance(250);
    expect(await pending).toEqual({ kind: 'failure', error: fail(3) });
    expect(records.map((info) => [info.attempt, info.elapsed, info.startedAt])).toEqual([
      [1, 40, 5_000],
      [2, 290, 5_000],
    ]);
  });

  it('[schedule-policy-info:2] [regression] each record retry builds has the failure or the value, never both', async () => {
    const records: Seen[] = [];
    const policy = (info: Seen): number => {
      records.push(info);
      return 0;
    };
    const failing = scripted(sequence([failWith(fail(1)), succeed('done')]));
    expect(await run(retry(failing.op, { times: 1, policy }))).toEqual({
      kind: 'ok',
      value: 'done',
    });
    const valued = scripted(sequence([succeed('first'), succeed('second')]));
    const retryIf = (value: string): boolean => value === 'first';
    expect(await run(retry(valued.op, { times: 1, retryIf, policy }))).toEqual({
      kind: 'ok',
      value: 'second',
    });
    expect(records.map((info) => ['error' in info, 'value' in info])).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it('[schedule-policy-info:3] [regression] a throwing policy is a defect after one run', async () => {
    const broken = new Error('policy broke');
    const seen: Seen[] = [];
    const failing = scripted(sequence([failWith(fail(1))]));
    const outcome = await run(
      retry(failing.op, {
        times: 3,
        policy: () => throwNow(broken),
        onAttempt: (info) => {
          seen.push(info);
        },
      }),
    );
    expect(failing.runs()).toBe(1);
    expect(seen).toHaveLength(1);
    expect(outcome).toEqual({ kind: 'defect', defect: broken });
  });

  it('[B-Schedule-coreconc03-06] [regression] count limit and elapsed limit, whichever first, inclusive', async () => {
    const clock = fakeClock();
    const counted = scripted(sequence([failWith(fail(1))]));
    await driven(clock, run(retry(counted.op, { times: 2, delay: 0 }), {}, { clock }));
    expect(counted.runs()).toBe(3);

    const within = (elapsedLog: number[]) => (info: Seen) => {
      elapsedLog.push(info.elapsed);
      return info.elapsed <= 1000 ? 500 : undefined;
    };

    const inclusive = fakeClock();
    const atLimit = scripted(sequence([failWith(fail(1))]));
    const atLog: number[] = [];
    const atPending = run(retry(atLimit.op, { policy: within(atLog) }), {}, { clock: inclusive });
    await flush();
    await inclusive.advance(500);
    await inclusive.advance(500);
    await inclusive.advance(500);
    await atPending;
    expect(atLog).toEqual([0, 500, 1000, 1500]);
    expect(atLimit.runs()).toBe(4);

    const beyond = fakeClock();
    const slowThird = scripted(
      sequence([failWith(fail(1)), failWith(fail(2)), failWith(fail(3), 1)]),
    );
    const beyondLog: number[] = [];
    const beyondPending = run(
      retry(slowThird.op, { policy: within(beyondLog) }),
      {},
      { clock: beyond },
    );
    await flush();
    await beyond.advance(500);
    await beyond.advance(500);
    await beyond.advance(1);
    await beyondPending;
    expect(beyondLog).toEqual([0, 500, 1001]);
    expect(slowThird.runs()).toBe(3);

    const mixed = fakeClock();
    const capped = scripted(sequence([failWith(fail(1))]));
    const cappedPending = run(
      retry(capped.op, {
        times: 1,
        policy: (info) => (info.elapsed <= 3_600_000 ? 10 : undefined),
      }),
      {},
      { clock: mixed },
    );
    await driven(mixed, cappedPending, 10);
    expect(capped.runs()).toBe(2);

    const unlimited = fakeClock();
    const thirty = scripted(sequence([failWith(fail(1))]));
    await driven(
      unlimited,
      run(
        retry(thirty.op, {
          policy: (info) => (info.attempt < 30 ? 0 : undefined),
        }),
        {},
        { clock: unlimited },
      ),
    );
    expect(thirty.runs()).toBe(30);
  });

  it('[new] no default times and no default wait (supersedes the PT-20 jittered default)', async () => {
    const s = scripted(sequence([failWith(fail(1))]));
    typeOnly(() => {
      // @ts-expect-error -- options are required
      retry(s.op);
      // @ts-expect-error -- `times` or `policy` is required
      retry(s.op, {});
      // @ts-expect-error -- a filter alone is not a limit
      retry(s.op, { retryOnError: 'Fail' });
    });
    expect(typeof retry(s.op, { times: 1 })).toBe('function');
    const exported = Object.keys(await import('../src/index.ts'));
    expect(exported).not.toContain('DEFAULT_RETRY_TIMES');
    expect(exported).not.toContain('DEFAULT_RETRY_POLICY');
  });

  it('[B-Effect-coreconc01-41] times counts extra tries and no time passes between them', async () => {
    const clock = fakeClock();
    const s = scripted(sequence([failWith(fail(1)), failWith(fail(2)), succeed(9)]));
    const outcome = await run(retry(s.op, { times: 2 }), {}, { clock });
    expect(s.runs()).toBe(3);
    expect(outcome).toEqual({ kind: 'ok', value: 9 });
    expect(clock.now()).toBe(0);
    expect(clock.pending).toEqual([]);
  });

  it('[new] a retry that succeeds early does not use the rest of the budget', async () => {
    const s = scripted(sequence([failWith(fail(1)), succeed('yes')]));
    const outcome = await run(retry(s.op, { times: 5 }));
    expect(s.runs()).toBe(2);
    expect(outcome.kind).toBe('ok');
  });

  it('[new] a delay waits on the run clock before each retry', async () => {
    const clock = fakeClock();
    const s = scripted<never, Fail>((attempt) => failWith(fail(attempt)));
    const pending = run(retry(s.op, { times: 2, delay: 250 }), {}, { clock });
    await flush();
    expect(clock.pending).toEqual([250]);
    expect(s.runs()).toBe(1);
    await clock.advance(250);
    expect(s.runs()).toBe(2);
    expect(clock.pending).toEqual([500]);
    await clock.advance(250);
    expect(s.runs()).toBe(3);
    expect(await pending).toEqual({ kind: 'failure', error: fail(3) });
  });

  it('[new] a failure carrying retryAfter sets the next wait', async () => {
    const clock = fakeClock();
    const s = scripted(sequence([failWith(throttled(1200)), succeed('through')]));
    const pending = run(retry(s.op, { times: 1, delay: 250 }), {}, { clock });
    await flush();
    expect(clock.pending).toEqual([1200]);
    expect(s.runs()).toBe(1);
    await clock.advance(1199);
    expect(s.runs()).toBe(1);
    await clock.advance(1);
    expect(s.runs()).toBe(2);
    expect(await pending).toEqual({ kind: 'ok', value: 'through' });

    const firstWait = async (
      retryAfter: unknown,
      options: { readonly delay?: number },
    ): Promise<{
      readonly waits: readonly number[];
      readonly runs: number;
    }> => {
      const c = fakeClock();
      const target = scripted(sequence([failWith(throttled(retryAfter)), succeed('through')]));
      const work = run(retry(target.op, { times: 1, ...options }), {}, { clock: c });
      await flush();
      const waits = [...c.pending];
      const runs = target.runs();
      await driven(c, work, 100_000);
      return { waits, runs };
    };
    expect((await firstWait(1200.2, { delay: 250 })).waits).toEqual([1201]);
    expect((await firstWait('soon', { delay: 250 })).waits).toEqual([250]);
    expect((await firstWait(-5, { delay: 250 })).waits).toEqual([250]);
    expect((await firstWait(Number.NaN, { delay: 250 })).waits).toEqual([250]);
    expect(await firstWait(1200, {})).toEqual({ waits: [1200], runs: 1 });
  });

  it("[new] a policy's wait gives way to a longer retryAfter", async () => {
    const clock = fakeClock();
    const s = scripted(
      sequence<string, Throttled>([
        failWith(throttled(700)),
        failWith(throttled(undefined)),
        succeed('through'),
      ]),
    );
    const pending = run(retry(s.op, { times: 2, policy: () => 100 }), {}, { clock });
    await flush();
    expect(clock.pending).toEqual([700]);
    await clock.advance(700);
    expect(clock.pending).toEqual([800]);
    await clock.advance(100);
    expect(await pending).toEqual({ kind: 'ok', value: 'through' });
  });

  it('[new] every attempt runs a fresh body', async () => {
    const seen: number[] = [];
    const fresh = op<{ errors: Fail }>('fresh')((ctx) => {
      let counter = 0;
      counter += 1;
      seen.push(counter);
      return ctx.fail(fail(counter));
    });
    const outcome = await run(retry(fresh, { times: 2 }));
    expect(seen).toEqual([1, 1, 1]);
    expect(outcome).toEqual({ kind: 'failure', error: fail(1) });
  });

  it('[new] the last ok value when retryIf still matches', async () => {
    const produced: { readonly ready: boolean; readonly n: number }[] = [];
    const s = scripted<{ readonly ready: boolean; readonly n: number }, never>((attempt) => {
      const value = { ready: false, n: attempt };
      produced.push(value);
      return succeed(value);
    });
    const outcome = await run(retry(s.op, { times: 2, retryIf: (v) => !v.ready }));
    expect(s.runs()).toBe(3);
    expect(outcome.kind).toBe('ok');
    expect(outcome.kind === 'ok' && outcome.value).toBe(produced[2]);
  });

  it('[new] invalid delay and options are rejected before running', () => {
    const s = scripted(sequence([failWith(fail(1))]));
    expect(() => retry(s.op, { times: 1, delay: -1 })).toThrow(RangeError);
    expect(() => retry(s.op, { times: 1, delay: Number.NaN })).toThrow(RangeError);
    expect(() => retry(s.op, { times: 1, delay: 1.5 })).toThrow(RangeError);
    expect(() => retry(s.op, { times: Number.POSITIVE_INFINITY })).toThrow(RangeError);
    expect(() => retry(s.op, { policy: () => 0 })).not.toThrow();
    expect(s.runs()).toBe(0);
  });

  it('[new] an aborted attempt is not retried', async () => {
    const controller = new AbortController();
    let started = 0;
    const stopping = op('stopping')<never>(async (ctx) => {
      started += 1;
      controller.abort('stop');
      await ctx.sleep(60_000);
      return throwNow(new Error('unreachable'));
    });
    const outcome = await run(retry(stopping, { times: 3 }), {}, { signal: controller.signal });
    expect(started).toBe(1);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'stop' });
  });

  describe('router delivery shapes', () => {
    interface Sent {
      readonly status: number;
      readonly retryable: boolean;
    }
    const BAD: Sent = { status: 502, retryable: true };
    const GOOD: Sent = { status: 200, retryable: false };

    it('[pr55] retry on an outcome value (PR 55 router delivery)', async () => {
      const clock = fakeClock();
      const s = scripted(sequence([succeed(BAD), succeed(GOOD)]));
      const pending = run(
        retry(s.op, { times: 1, delay: 250, retryIf: (o) => o.retryable }),
        {},
        { clock },
      );
      await driven(clock, pending, 250);
      expect(s.runs()).toBe(2);
      expect(await pending).toEqual({ kind: 'ok', value: GOOD });

      const both = scripted(sequence([succeed(BAD), succeed({ status: 503, retryable: true })]));
      const second = await driven(
        clock,
        run(retry(both.op, { times: 1, delay: 250, retryIf: (o) => o.retryable }), {}, { clock }),
        250,
      );
      expect(both.runs()).toBe(2);
      expect(second).toEqual({
        kind: 'ok',
        value: { status: 503, retryable: true },
      });

      typeOnly(() => {
        const typed: Op<Sent> = retry(s.op, { times: 1 });
        return typed;
      });
    });

    it('[pr55] the time budget is checked inside the attempt', async () => {
      const clock = fakeClock({ now: 0 });
      const DEADLINE = 400;
      const MIN_LEFT = 250;
      let sends = 0;
      const attempt = op('attempt')(async (
        ctx,
      ): Promise<{ status: number; retryable: boolean; error?: string }> => {
        await Promise.resolve();
        if (DEADLINE - ctx.now() < MIN_LEFT)
          return { status: 0, retryable: false, error: 'budget' };
        sends += 1;
        return { status: 502, retryable: true };
      });
      const pending = run(
        retry(attempt, { times: 1, delay: 250, retryIf: (o) => o.retryable }),
        {},
        { clock },
      );
      await flush();
      expect(sends).toBe(1);
      expect(clock.pending).toEqual([250]);
      await clock.advance(250);
      expect(await pending).toEqual({
        kind: 'ok',
        value: { status: 0, retryable: false, error: 'budget' },
      });
      expect(sends).toBe(1);
    });

    it('[pr55] real sleep with a pinned wall clock', async () => {
      const NOW = Date.UTC(2026, 0, 1);
      const clock = fakeClock({ now: NOW, sleep: 'real' });
      const marks: { readonly at: number; readonly wall: number }[] = [];
      let sends = 0;
      const attempt = op('attempt')(async (ctx): Promise<Sent> => {
        await Promise.resolve();
        sends += 1;
        marks.push({ at: performance.now(), wall: ctx.now() });
        return sends === 1 ? BAD : GOOD;
      });
      const outcome = await run(
        retry(attempt, { times: 1, delay: 250, retryIf: (o) => o.retryable }),
        {},
        { clock },
      );
      expect(outcome).toEqual({ kind: 'ok', value: GOOD });
      expect(marks).toHaveLength(2);
      expect((marks[1]?.at ?? 0) - (marks[0]?.at ?? 0)).toBeGreaterThanOrEqual(
        250 - REAL_SLEEP_SLACK_MS,
      );
      expect(marks.map((m) => m.wall)).toEqual([NOW, NOW]);
    });

    it('[B-Effect-coreconc01-38] router delivery retries only the retryable failure once with a 250 ms wait', async () => {
      class RetryableOutcome extends NamedError('RetryableOutcome') {}
      class PermanentOutcome extends NamedError('PermanentOutcome') {}
      type Delivery = RetryableOutcome | PermanentOutcome;
      const options = {
        times: 1,
        delay: 250,
        retryOnError: 'RetryableOutcome',
      } as const;

      const clock = fakeClock();
      const flaky = scripted<string, Delivery>((n) =>
        n === 1 ? failWith(new RetryableOutcome()) : succeed('sent'),
      );
      const first = run(retry(flaky.op, options), {}, { clock });
      await flush();
      expect(flaky.runs()).toBe(1);
      expect(clock.pending).toEqual([250]);
      await clock.advance(250);
      expect(flaky.runs()).toBe(2);
      expect(await first).toEqual({ kind: 'ok', value: 'sent' });

      const permanentClock = fakeClock();
      const permanent = scripted<string, Delivery>(() => failWith(new PermanentOutcome()));
      const second = await run(retry(permanent.op, options), {}, { clock: permanentClock });
      expect(permanent.runs()).toBe(1);
      expect(permanentClock.pending).toEqual([]);
      expect(second.kind === 'failure' && second.error.name).toBe('PermanentOutcome');

      const repeatClock = fakeClock();
      const repeating = scripted<string, Delivery>(() => failWith(new RetryableOutcome()));
      const third = run(retry(repeating.op, options), {}, { clock: repeatClock });
      await flush();
      await repeatClock.advance(250);
      const last: Result<string, Delivery> = await third;
      expect(repeating.runs()).toBe(2);
      expect(last.kind === 'failure' && last.error.name).toBe('RetryableOutcome');
    });
  });

  it('[s2-only] abort while waiting between attempts', async () => {
    const clock = fakeClock();
    const controller = new AbortController();
    const s = scripted(sequence([failWith(fail(1))]));
    const pending = run(
      retry(s.op, { times: 5, delay: 1000 }),
      {},
      { clock, signal: controller.signal },
    );
    await flush();
    expect(clock.pending).toEqual([1000]);
    controller.abort('halt');
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
    expect(clock.pending).toEqual([]);
    expect(s.runs()).toBe(1);
  });

  it(
    '[B-Channel-coreconc01-01] long retry runs stay linear in cost',
    async () => {
      const clock = fakeClock();
      const controller = new AbortController();
      const { signal } = controller;
      let adds = 0;
      let removes = 0;
      const add = signal.addEventListener.bind(signal);
      const remove = signal.removeEventListener.bind(signal);
      Object.defineProperty(signal, 'addEventListener', {
        value: (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | AddEventListenerOptions,
        ) => {
          if (type === 'abort') adds += 1;
          add(type, listener, options);
        },
      });
      Object.defineProperty(signal, 'removeEventListener', {
        value: (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | EventListenerOptions,
        ) => {
          if (type === 'abort') removes += 1;
          remove(type, listener, options);
        },
      });
      const LIMIT = 2000;
      const s = scripted((n) => (n <= LIMIT ? failWith(fail(n)) : succeed('finally')));
      const outcome = await driven(
        clock,
        run(retry(s.op, { times: LIMIT, delay: 0 }), {}, { clock, signal }),
      );
      expect(outcome).toEqual({ kind: 'ok', value: 'finally' });
      expect(adds - removes).toBe(0);
    },
    LONG_RUN_TIMEOUT_MS,
  );

  it('[s2-only] typing of retry', () => {
    const s = scripted(sequence([failWith(new SourceDown() as SourceDown | Busy)]));
    typeOnly(() => {
      const same: Op<never, SourceDown | Busy> = retry(s.op, { times: 1 });
      // @ts-expect-error -- 'Missing' is not a tag of the op's failure type
      retry(s.op, { times: 1, retryOnError: 'Missing' });
      return same;
    });
    expect(typeof retry(s.op, { times: 1, retryOnError: 'Busy' })).toBe('function');
  });
});
