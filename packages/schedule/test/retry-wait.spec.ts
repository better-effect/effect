import { op, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import { driven, failWith, flush, scripted, sequence, succeed, throwNow } from './support/ops.ts';
import { abortable, fail, throttled } from './support/retry.ts';
import type { Fail, Throttled } from './support/retry.ts';

describe('schedule/retry', () => {
  it('[B-Effect-coreconc01-41] times counts extra tries and no time passes between them', async () => {
    const clock = fakeClock();
    const s = scripted(sequence([failWith(fail(1)), failWith(fail(2)), succeed(9)]));
    const outcome = await run(retry(s.op, { times: 2 }), {}, { clock });
    expect(s.runs()).toBe(3);
    expect(outcome).toStrictEqual({ kind: 'ok', value: 9 });
    expect(clock.now()).toBe(0);
    expect(clock.pending()).toStrictEqual([]);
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
    expect(clock.pending()).toStrictEqual([250]);
    expect(s.runs()).toBe(1);
    await clock.advance(250);
    expect(s.runs()).toBe(2);
    expect(clock.pending()).toStrictEqual([500]);
    await clock.advance(250);
    expect(s.runs()).toBe(3);
    expect(await pending).toStrictEqual({ kind: 'failure', error: fail(3) });
  });

  it('[new] a failure carrying retryAfter sets the next wait', async () => {
    const clock = fakeClock();
    const s = scripted(sequence([failWith(throttled(1200)), succeed('through')]));
    const pending = run(retry(s.op, { times: 1, delay: 250 }), {}, { clock });
    await flush();
    expect(clock.pending()).toStrictEqual([1200]);
    expect(s.runs()).toBe(1);
    await clock.advance(1199);
    expect(s.runs()).toBe(1);
    await clock.advance(1);
    expect(s.runs()).toBe(2);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'through' });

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
      const waits = c.pending();
      const runs = target.runs();
      await driven(c, work, 100_000);
      return { waits, runs };
    };
    expect((await firstWait(1200.2, { delay: 250 })).waits).toStrictEqual([1201]);
    expect((await firstWait('soon', { delay: 250 })).waits).toStrictEqual([250]);
    expect((await firstWait(-5, { delay: 250 })).waits).toStrictEqual([250]);
    expect((await firstWait(Number.NaN, { delay: 250 })).waits).toStrictEqual([250]);
    expect(await firstWait(1200, {})).toStrictEqual({ waits: [1200], runs: 1 });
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
    expect(clock.pending()).toStrictEqual([700]);
    await clock.advance(700);
    expect(clock.pending()).toStrictEqual([800]);
    await clock.advance(100);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'through' });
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
    expect(seen).toStrictEqual([1, 1, 1]);
    expect(outcome).toStrictEqual({ kind: 'failure', error: fail(1) });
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

  it('[new] [regression] invalid delay and options are rejected before running', () => {
    const s = scripted(sequence([failWith(fail(1))]));
    expect(() => retry(s.op, { times: 1, delay: -1 })).toThrow(RangeError);
    expect(() => retry(s.op, { times: 1, delay: Number.NaN })).toThrow(RangeError);
    expect(() => retry(s.op, { times: 1, delay: 1.5 })).toThrow(RangeError);
    expect(() => retry(s.op, { times: Number.NEGATIVE_INFINITY })).toThrow(RangeError);
    expect(() => retry(s.op, { policy: () => 0 })).not.toThrow();
    expect(s.runs()).toBe(0);
  });

  it('[RWT-01] [regression] an attempt that returns aborted is not retried when the caller did not abort', async () => {
    let started = 0;
    const quitting: Op<never> = async () => {
      started += 1;
      return Promise.resolve({ kind: 'aborted', reason: 'quit' });
    };
    const outcome = await run(retry(quitting, { times: 3 }));
    expect(started).toBe(1);
    expect(outcome).toStrictEqual({ kind: 'defect', defect: 'quit' });
  });

  it('[new] an aborted attempt is not retried', async () => {
    let stop = (): void => undefined;
    let started = 0;
    const stopping = op('stopping')<never>(async (ctx) => {
      started += 1;
      stop();
      await ctx.sleep(60_000, { signal: ctx.signal });
      return throwNow(new Error('unreachable'));
    });
    const pending = abortable(retry(stopping, { times: 3 }));
    stop = () => {
      pending.abort('stop');
    };
    const outcome = await pending.start();
    expect(started).toBe(1);
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'stop' });
  });
});
