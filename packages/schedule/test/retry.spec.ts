import { op, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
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
import { Busy, Other, SourceDown, fail } from './support/retry.ts';
import type { Fail, Tagged3 } from './support/retry.ts';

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
    expect(open.runs()).toBe(4);
    expect(first).toEqual({ kind: 'failure', error: { name: 'N', n: 6 } });

    const raised = scripted(plan);
    const last = await driven(
      clock,
      run(retry(raised.op, { retryOnError: decide, times: 9, policy: () => 0 }), {}, { clock }),
    );
    expect(raised.runs()).toBe(10);
    expect(last).toEqual({ kind: 'failure', error: { name: 'N', n: 0 } });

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
          retryOnError: async (e) => Promise.resolve(decide(e)),
          policy: () => 0,
        }),
        {},
        { clock },
      ),
    );
    expect(asynchronous.runs()).toBe(4);
    expect(third).toEqual({ kind: 'failure', error: { name: 'N', n: 6 } });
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
          await flush();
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
        retryOnError: async () => Promise.reject(boom),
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
          return throwNow(cleanupError);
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
});
