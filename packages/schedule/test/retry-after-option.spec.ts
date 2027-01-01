import { NamedError, run } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import { DEFAULT_RETRY_AFTER } from '../src/retry.ts';
import type { RetryOptions } from '../src/index.ts';
import { driven, failWith, flush, scripted, sequence, succeed, throwNow } from './support/ops.ts';
import type { Scripted } from './support/ops.ts';

const VALUE = 'done';
const DRIVE_STEP = 100_000;
const POLICY_RESULT_MESSAGE =
  'retry needs a policy result of 0 or more milliseconds, or undefined to stop';

interface Throttled {
  readonly name: 'Throttled';
  readonly retryAfter?: unknown;
}

type Target = Scripted<string, Throttled>;
type Options = RetryOptions<string, Throttled>;

const throttled = (retryAfter: unknown): Throttled => ({ name: 'Throttled', retryAfter });

const failsOnce = (error: Throttled): Target =>
  scripted<string, Throttled>(sequence([failWith(error), succeed(VALUE)]));

async function firstWait(error: Throttled, options: Options) {
  const target = failsOnce(error);
  const clock = fakeClock();
  const outcome = run(retry(target.op, options), {}, { clock });
  await flush();
  const waits = clock.pending();
  const runs = target.runs();
  return { waits, runs, outcome: await driven(clock, outcome, DRIVE_STEP) };
}

const recorder = (answer: number | undefined) => {
  const asked: Throttled[] = [];
  const reader = (error: Throttled): number | undefined => {
    asked.push(error);
    return answer;
  };
  return { asked, reader };
};

const LATE_HINT = 700;

class Late {
  readonly name = 'Throttled';
  get retryAfter(): number {
    return LATE_HINT;
  }
}

class Hinted extends NamedError('Hinted')<{ retryAfter: number }> {}

const withAccessor = (value: number): Throttled =>
  Object.defineProperty({ name: 'Throttled' } satisfies Throttled, 'retryAfter', {
    get: () => value,
    enumerable: true,
  });

const callable = (retryAfter: number): (() => undefined) =>
  Object.assign(() => undefined, { retryAfter });

describe('retry with the retryAfter option', () => {
  it('[RO-01] false turns the hint off', async () => {
    const withDelay = await firstWait(throttled(700), { times: 1, delay: 250, retryAfter: false });
    expect(withDelay.waits).toStrictEqual([250]);
    const without = await firstWait(throttled(700), { times: 1, retryAfter: false });
    expect(without).toStrictEqual({ waits: [], runs: 2, outcome: { kind: 'ok', value: VALUE } });
  });

  it('[RO-02] a reader replaces the own field of the failure', async () => {
    const plain = await firstWait({ name: 'Throttled' }, { times: 1, retryAfter: () => 700 });
    expect(plain.waits).toStrictEqual([700]);
    const rounded = await firstWait(throttled(900), {
      times: 1,
      delay: 50,
      retryAfter: () => 100.2,
    });
    expect(rounded.waits).toStrictEqual([101]);
  });

  it('[RO-03] an answer that is not a finite number of 0 or more is no hint', async () => {
    for (const answer of [undefined, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const seen = await firstWait(throttled(700), {
        times: 1,
        delay: 250,
        retryAfter: () => answer,
      });
      expect(seen.waits).toStrictEqual([250]);
      expect(seen.outcome).toStrictEqual({ kind: 'ok', value: VALUE });
    }
  });

  it('[RO-04] a reader that throws ends the retry with that defect', async () => {
    const boom = new Error('reader failed');
    const target = failsOnce(throttled(700));
    const clock = fakeClock();
    const outcome = run(
      retry(target.op, { times: 1, retryAfter: () => throwNow(boom) }),
      {},
      { clock },
    );
    await flush();
    expect(clock.pending()).toStrictEqual([]);
    expect(target.runs()).toBe(1);
    const settled = await outcome;
    expect(settled.kind).toBe('defect');
    expect(settled.kind === 'defect' ? settled.defect : undefined).toBe(boom);
  });

  it('[RO-05] the reader is asked once for each retry decision, and never otherwise', async () => {
    const failure = throttled(10);
    const once = recorder(100);
    await firstWait(failure, { times: 1, retryAfter: once.reader });
    expect(once.asked).toStrictEqual([failure]);
    expect(once.asked[0]).toBe(failure);

    const stopped = recorder(100);
    await firstWait(failure, { times: 1, policy: () => undefined, retryAfter: stopped.reader });
    const spent = recorder(100);
    await firstWait(failure, { times: 0, retryAfter: spent.reader });
    const refused = recorder(100);
    await firstWait(failure, { times: 1, retryOnError: () => false, retryAfter: refused.reader });
    expect([stopped.asked, spent.asked, refused.asked]).toStrictEqual([[], [], []]);

    const ofValue = recorder(100);
    const target = scripted<string, Throttled>(() => succeed(VALUE));
    const clock = fakeClock();
    const outcome = run(
      retry(target.op, {
        times: 1,
        delay: 250,
        retryIf: () => target.runs() === 1,
        retryAfter: ofValue.reader,
      }),
      {},
      { clock },
    );
    await flush();
    expect(await driven(clock, outcome, DRIVE_STEP)).toStrictEqual({ kind: 'ok', value: VALUE });
    expect(ofValue.asked).toStrictEqual([]);
  });

  it('[RO-14] a policy that answers NaN ends the run before the reader is asked', async () => {
    const seen = recorder(100);
    const target = failsOnce(throttled(700));
    const clock = fakeClock();
    const outcome = run(
      retry(target.op, { times: 1, policy: () => Number.NaN, retryAfter: seen.reader }),
      {},
      { clock },
    );
    await flush();
    expect(seen.asked).toStrictEqual([]);
    expect(target.runs()).toBe(1);
    expect(clock.pending()).toStrictEqual([]);
    const settled = await outcome;
    expect(settled.kind).toBe('defect');
    const defect = settled.kind === 'defect' ? settled.defect : undefined;
    expect(defect).toBeInstanceOf(RangeError);
    expect(defect instanceof Error ? defect.message : undefined).toBe(POLICY_RESULT_MESSAGE);
  });

  it('[RO-06] by default a retryAfter that is only inherited is no hint', async () => {
    const seen = await firstWait(new Late(), { times: 1 });
    expect(seen).toStrictEqual({ waits: [], runs: 2, outcome: { kind: 'ok', value: VALUE } });
  });

  it('[RO-07] by default an own retryAfter is a hint', async () => {
    const own = [throttled(700), withAccessor(700), new Hinted({ retryAfter: 700 })];
    for (const failure of own) {
      const target = scripted<string, unknown>(sequence([failWith(failure), succeed(VALUE)]));
      const clock = fakeClock();
      const outcome = run(retry(target.op, { times: 1 }), {}, { clock });
      await flush();
      expect(clock.pending()).toStrictEqual([700]);
      expect(await driven(clock, outcome, DRIVE_STEP)).toStrictEqual({ kind: 'ok', value: VALUE });
    }
  });

  it('[RO-08] a change of the options after the call has no effect', async () => {
    const options: Options = { times: 1, retryAfter: () => 700 };
    const target = failsOnce(throttled(10));
    const retried = retry(target.op, options);
    Reflect.set(options, 'retryAfter', false);
    Reflect.set(options, 'times', 0);
    const clock = fakeClock();
    const outcome = run(retried, {}, { clock });
    await flush();
    expect(clock.pending()).toStrictEqual([700]);
    expect(await driven(clock, outcome, DRIVE_STEP)).toStrictEqual({ kind: 'ok', value: VALUE });
  });

  it('[RO-09] by default an own retryAfter on a callable failure is a hint', async () => {
    const failure = callable(700);
    const target = scripted<string, unknown>(sequence([failWith(failure), succeed(VALUE)]));
    const clock = fakeClock();
    const outcome = run(retry(target.op, { times: 1 }), {}, { clock });
    await flush();
    expect(clock.pending()).toStrictEqual([700]);
    expect(await driven(clock, outcome, DRIVE_STEP)).toStrictEqual({ kind: 'ok', value: VALUE });
  });

  it('[RO-10] DEFAULT_RETRY_AFTER answers the own retryAfter of an object or a function', () => {
    for (const ms of [700, 0, 100.2]) {
      expect(DEFAULT_RETRY_AFTER(throttled(ms))).toBe(ms);
      expect(DEFAULT_RETRY_AFTER(withAccessor(ms))).toBe(ms);
      expect(DEFAULT_RETRY_AFTER(callable(ms))).toBe(ms);
    }
  });

  it('[RO-11] DEFAULT_RETRY_AFTER answers undefined for a missing, inherited or unusable field', () => {
    expect(DEFAULT_RETRY_AFTER({ name: 'Throttled' })).toBeUndefined();
    expect(DEFAULT_RETRY_AFTER(new Late())).toBeUndefined();
    for (const field of [-5, Number.NaN, Number.POSITIVE_INFINITY, 'soon']) {
      expect(DEFAULT_RETRY_AFTER(throttled(field))).toBeUndefined();
    }
  });

  it('[RO-12] DEFAULT_RETRY_AFTER answers undefined for a value without fields and passes on a throwing accessor', () => {
    for (const value of [null, undefined, 700, 'soon', true, Symbol('s')]) {
      expect(DEFAULT_RETRY_AFTER(value)).toBeUndefined();
    }
    const broken = Object.defineProperty({ name: 'Throttled' }, 'retryAfter', {
      get: () => throwNow(new Error('accessor failed')),
    });
    expect(() => DEFAULT_RETRY_AFTER(broken)).toThrow('accessor failed');
  });

  it('[RO-13] a list of names given to retryOnError is copied at the call', async () => {
    const names: Throttled['name'][] = ['Throttled'];
    const target = failsOnce(throttled(10));
    const retried = retry(target.op, { times: 1, retryOnError: names });
    names.length = 0;
    const clock = fakeClock();
    const outcome = run(retried, {}, { clock });
    await flush();
    expect(await driven(clock, outcome, DRIVE_STEP)).toStrictEqual({ kind: 'ok', value: VALUE });
    expect(target.runs()).toBe(2);
  });
});
