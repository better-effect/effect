import { run } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import type { RetryOptions } from '../src/index.ts';
import { driven, failWith, flush, scripted, sequence, succeed } from './support/ops.ts';
import type { Scripted } from './support/ops.ts';

const VALUE = 'done';
const DRIVE_STEP = 100_000;

interface Throttled {
  readonly name: 'Throttled';
  readonly retryAfter?: unknown;
}

type Target = Scripted<string, Throttled>;
type Options = RetryOptions<string, Throttled>;

const throttled = (retryAfter: unknown): Throttled => ({ name: 'Throttled', retryAfter });

const failsOnce = (retryAfter: unknown): Target =>
  scripted<string, Throttled>(sequence([failWith(throttled(retryAfter)), succeed(VALUE)]));

/** Starts the retry on a fresh clock and lets it move as far as it can without time passing. */
async function start(target: Target, options: Options) {
  const clock = fakeClock();
  const controller = new AbortController();
  const outcome = run(retry(target.op, options), {}, { clock, signal: controller.signal });
  await flush();
  return { clock, controller, outcome, waits: [...clock.pending], runs: target.runs() };
}

/** The pending sleeps and the runs after the first flush, and the outcome once the clock was driven. */
async function firstWait(retryAfter: unknown, options: Options) {
  const started = await start(failsOnce(retryAfter), options);
  const outcome = await driven(started.clock, started.outcome, DRIVE_STEP);
  return { waits: started.waits, runs: started.runs, outcome };
}

describe('retry and the Retry-After hint', () => {
  it('[RA-01] a hint shorter than the delay does not shorten the wait', async () => {
    for (const retryAfter of [100, 0, 100.2]) {
      expect((await firstWait(retryAfter, { times: 1, delay: 250 })).waits).toStrictEqual([250]);
    }
  });

  it('[RA-02] the larger of the policy result and the hint is waited', async () => {
    expect((await firstWait(60, { times: 1, policy: () => 120.3 })).waits).toStrictEqual([121]);
    expect((await firstWait(700, { times: 1, policy: () => 100 })).waits).toStrictEqual([700]);
  });

  it('[RA-03] the hint is waited when neither a delay nor a policy is given', async () => {
    const target = failsOnce(1200);
    const started = await start(target, { times: 1 });
    expect(started.waits).toStrictEqual([1200]);
    expect(started.runs).toBe(1);
    await started.clock.advance(1199);
    expect(target.runs()).toBe(1);
    await started.clock.advance(1);
    expect(target.runs()).toBe(2);
    expect(await started.outcome).toStrictEqual({ kind: 'ok', value: VALUE });
    expect((await firstWait(1200.2, { times: 1 })).waits).toStrictEqual([1201]);
  });

  it('[RA-04] [regression] a hint that is not a finite number of 0 or more is ignored', async () => {
    for (const retryAfter of ['soon', -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const seen = await firstWait(retryAfter, { times: 1 });
      expect(seen).toStrictEqual({ waits: [], runs: 2, outcome: { kind: 'ok', value: VALUE } });
    }
  });

  it('[RA-05] [regression] a policy that stops is not overruled by a hint', async () => {
    const seen = await firstWait(700, { times: 1, policy: () => undefined });
    expect(seen).toStrictEqual({
      waits: [],
      runs: 1,
      outcome: { kind: 'failure', error: throttled(700) },
    });
  });

  it('[RA-06] [regression] a value is never read as a hint', async () => {
    const value = { retryAfter: 900 };
    const target = scripted<typeof value, never>(() => succeed(value));
    const clock = fakeClock();
    const retried = retry(target.op, { times: 1, delay: 250, retryIf: () => target.runs() === 1 });
    const outcome = run(retried, {}, { clock });
    await flush();
    expect(clock.pending).toStrictEqual([250]);
    expect(await driven(clock, outcome, DRIVE_STEP)).toStrictEqual({ kind: 'ok', value });
  });

  it('[RA-07] the wait for a hint can be aborted', async () => {
    const target = scripted<string, Throttled>(() => failWith(throttled(1200)));
    const started = await start(target, { times: 1 });
    expect(started.waits).toStrictEqual([1200]);
    started.controller.abort('halt');
    expect(await started.outcome).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(started.clock.pending).toStrictEqual([]);
    expect(target.runs()).toBe(1);
  });
});
