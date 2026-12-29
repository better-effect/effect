import { settleSync } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { breaker } from '../src/index.ts';
import { KEY, TRIAL_MS, bad, call, good, switchable, together, trip } from './support/breaker.ts';
import { throwNow } from './support/ops.ts';

const THRESHOLD_MESSAGE = 'breaker needs a failureThreshold of 1 or more, as a whole number';
const TRIALS_MESSAGE = 'breaker needs halfOpenTrials of 1 or more, as a whole number';
const OPEN_MESSAGE = 'breaker needs an open time of 0 or more milliseconds';
const PAIR_MESSAGE = 'breaker needs a store and a key together, or neither';

const BAD_COUNTS = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY];
const FIELDS = ['cooldown', 'failureThreshold', 'halfOpenTrials', 'key', 'store'];

function refusalOf(options: object): unknown {
  const made = settleSync<unknown>(() => Reflect.apply(breaker, undefined, [options]));
  return made.kind === 'defect' ? made.defect : 'accepted';
}

function expectRangeError(options: object, message: string): void {
  const refusal = refusalOf(options);
  expect(refusal).toBeInstanceOf(RangeError);
  expect(String(refusal)).toBe(`RangeError: ${message}`);
}

describe('schedule/breaker options', () => {
  it('[BRK-38] a failureThreshold of 0, -1, 1.5, NaN or Infinity is refused with its own message', () => {
    for (const failureThreshold of BAD_COUNTS) {
      expectRangeError({ failureThreshold }, THRESHOLD_MESSAGE);
    }
  });

  it('[BRK-39] a halfOpenTrials of 0, -1, 1.5, NaN or Infinity is refused with its own message', () => {
    for (const halfOpenTrials of BAD_COUNTS) expectRangeError({ halfOpenTrials }, TRIALS_MESSAGE);
  });

  it('[BRK-40] an open time that is negative, NaN or Infinity is refused with its own message', () => {
    for (const cooldown of [-1, -0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectRangeError({ cooldown }, OPEN_MESSAGE);
    }
  });

  it('[BRK-41] a store without a key, and a key without a store, are refused', () => {
    const { calls, store } = switchable();
    expectRangeError({ store }, PAIR_MESSAGE);
    expectRangeError({ key: KEY }, PAIR_MESSAGE);
    expect(calls).toStrictEqual([]);
  });

  it('[BRK-42] each option is read once, and a later change has no effect', async () => {
    const clock = fakeClock();
    const first = switchable();
    const later = switchable();
    const reads: string[] = [];
    const read = <T>(name: string, value: T): T => {
      reads.push(name);
      return value;
    };
    const values = {
      failureThreshold: 2,
      cooldown: 40,
      halfOpenTrials: 2,
      store: first.store,
      key: KEY,
    };
    const guard = breaker({
      get failureThreshold() {
        return read('failureThreshold', values.failureThreshold);
      },
      get cooldown() {
        return read('cooldown', values.cooldown);
      },
      get halfOpenTrials() {
        return read('halfOpenTrials', values.halfOpenTrials);
      },
      get store() {
        return read('store', values.store);
      },
      get key() {
        return read('key', values.key);
      },
    });
    Object.assign(values, {
      failureThreshold: 9,
      cooldown: 7000,
      halfOpenTrials: 1,
      store: later.store,
      key: 'later',
    });
    await trip(guard(bad().op), clock, 2);
    expect(await call(guard(good().op), clock)).toBe(40);
    await clock.advance(40);
    expect(await together(guard(good(TRIAL_MS).op), clock, 3)).toStrictEqual(['ok', 'ok', 0]);
    expect([...first.map.keys()]).toStrictEqual([KEY]);
    expect(later.calls).toStrictEqual([]);
    expect(reads.toSorted()).toStrictEqual(FIELDS);
  });

  it('[BRK-43] a getter that throws ends the breaker call with the thrown value', () => {
    for (const field of FIELDS) {
      const thrown = new Error(`no ${field}`);
      const options = Object.defineProperty({}, field, {
        enumerable: true,
        get: () => throwNow(thrown),
      });
      expect(refusalOf(options)).toBe(thrown);
    }
  });
});
