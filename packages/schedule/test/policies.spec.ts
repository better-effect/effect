import { describe, expect, it } from '@rstest/core';
import type { PolicyInfo } from '../src/index.ts';
import {
  DEFAULT_EXPONENTIAL_FACTOR,
  DEFAULT_EXPONENTIAL_MAX_DELAY,
  exponential,
  jitter,
  maxElapsed,
} from '../src/index.ts';

function record(attempt = 1, randomValue = 0.5, elapsed = 0) {
  let draws = 0;
  const info: PolicyInfo = {
    attempt,
    elapsed,
    startedAt: 0,
    random: () => {
      draws += 1;
      return randomValue;
    },
  };
  return { info, draws: () => draws };
}

describe('schedule/policies', () => {
  it('[SPOL-01] exponential grows by its factor without rounding', () => {
    const defaultPolicy = exponential({ base: 100 });
    expect([1, 2, 3, 4].map((attempt) => defaultPolicy(record(attempt).info))).toStrictEqual([
      100, 200, 400, 800,
    ]);
    const triple = exponential({ base: 100, factor: 3 });
    expect([1, 2, 3].map((attempt) => triple(record(attempt).info))).toStrictEqual([100, 300, 900]);
    const flat = exponential({ base: 100, factor: 1 });
    expect([1, 2, 3].map((attempt) => flat(record(attempt).info))).toStrictEqual([100, 100, 100]);
    const fractional = exponential({ base: 1.5 });
    expect([1, 2, 3].map((attempt) => fractional(record(attempt).info))).toStrictEqual([1.5, 3, 6]);
  });

  it('[SPOL-02] exponential caps waits but never stops', () => {
    const capped = exponential({ base: 100, maxDelay: 500 });
    expect([1, 2, 3, 4, 5, 1000].map((attempt) => capped(record(attempt).info))).toStrictEqual([
      100, 200, 400, 500, 500, 500,
    ]);
    expect(exponential({ base: 100, maxDelay: 50 })(record().info)).toBe(50);
    expect(exponential({ base: 100, maxDelay: 0 })(record().info)).toBe(0);
    expect(exponential({ base: 100, maxDelay: Infinity })(record(1000).info)).toBe(100 * 2 ** 999);
  });

  it('[SPOL-03] exponential rejects invalid options immediately', () => {
    for (const base of [0, -1, NaN, Infinity]) {
      expect(() => exponential({ base })).toThrow(
        new RangeError('exponential needs a finite base above 0 milliseconds'),
      );
    }
    for (const factor of [0.5, 0, NaN, Infinity]) {
      expect(() => exponential({ base: 10, factor })).toThrow(
        new RangeError('exponential needs a finite factor of 1 or more'),
      );
    }
    for (const maxDelay of [-1, NaN]) {
      expect(() => exponential({ base: 10, maxDelay })).toThrow(
        new RangeError('exponential needs a maxDelay of 0 or more milliseconds'),
      );
    }
    expect(exponential({ base: 10, maxDelay: Infinity })(record().info)).toBeDefined();
  });

  it('[SPOL-04] full jitter draws one random part for each valid wait [B-Schedule-coreconc03-07]', () => {
    for (const [value, expected] of [
      [0, 0],
      [0.5, 500],
      [0.9999, 999],
    ] as const) {
      const current = record(1, value);
      expect(jitter(() => 1000)(current.info)).toBe(expected);
      expect(current.draws()).toBe(1);
    }
    for (let index = 0; index < 20; index += 1) {
      const value = index / 20;
      expect(jitter(() => 1000)(record(1, value).info)).toBe(Math.floor(1000 * value));
    }
    expect(jitter(() => 2.5)(record(1, 0.9).info)).toBe(2);
    expect(jitter(exponential({ base: 100 }))(record(3, 0.5).info)).toBe(200);
  });

  it('[SPOL-05] jitter preserves stops, zero waits and the original record', () => {
    let received: PolicyInfo | undefined;
    const stopped = record();
    expect(
      jitter((info) => {
        received = info;
        return undefined;
      })(stopped.info),
    ).toBeUndefined();
    expect(stopped.draws()).toBe(0);
    expect(received).toBe(stopped.info);
    expect(jitter(() => 0)(record().info)).toBe(0);
  });

  it('[SPOL-06] maxElapsed includes its boundary and skips the wrapped policy past it [B-Schedule-coreconc03-01]', () => {
    const seen: number[] = [];
    const bounded = maxElapsed((info) => {
      seen.push(info.elapsed);
      return 100;
    }, 1000);
    expect([0, 1000, 1001].map((elapsed) => bounded(record(1, 0, elapsed).info))).toStrictEqual([
      100,
      100,
      undefined,
    ]);
    expect(seen).toStrictEqual([0, 1000]);
    expect(maxElapsed(() => undefined, 100)(record().info)).toBeUndefined();
    expect(maxElapsed(() => 1, 0)(record(1, 0, 0).info)).toBe(1);
    expect(maxElapsed(() => 1, 0)(record(1, 0, 1).info)).toBeUndefined();
    expect(maxElapsed(() => 1, Infinity)(record(1, 0, 100000).info)).toBe(1);
  });

  it('[SPOL-07] maxElapsed rejects a negative or NaN limit immediately', () => {
    for (const ms of [-1, NaN]) {
      expect(() => maxElapsed(() => 1, ms)).toThrow(
        new RangeError('maxElapsed needs a limit of 0 or more milliseconds'),
      );
    }
  });

  it('[SPOL-14] jitter and maxElapsed preserve unusable waits for retry validation', () => {
    for (const wait of [-5, -0.5, NaN, Infinity, -Infinity]) {
      const current = record(1, 0);
      expect(Object.is(jitter(() => wait)(current.info), wait)).toBe(true);
      expect(Object.is(jitter(() => wait, { min: 0.8, max: 1.2 })(current.info), wait)).toBe(true);
      expect(Object.is(maxElapsed(() => wait, 100)(current.info), wait)).toBe(true);
      expect(current.draws()).toBe(0);
    }
  });

  it('[SPOL-15] the compatibility band uses the configured multiplier range', () => {
    const band = { min: 0.8, max: 1.2 };
    for (const [value, expected] of [
      [0, 800],
      [0.5, 1000],
      [0.9999, 1199],
    ] as const) {
      expect(jitter(() => 1000, band)(record(1, value).info)).toBe(expected);
    }
    for (let index = 0; index < 20; index += 1) {
      const value = index / 20;
      expect(jitter(() => 1000, band)(record(1, value).info)).toBe(
        Math.floor(1000 * (0.8 + 0.4 * value)),
      );
      expect(jitter(() => 1000, { min: 0, max: 1 })(record(1, value).info)).toBe(
        jitter(() => 1000)(record(1, value).info),
      );
    }
    expect(jitter(() => 2.5, { min: 1, max: 1 })(record(1, 0.6).info)).toBe(2);
    const stopped = record(1, 0.5);
    expect(jitter(() => undefined, band)(stopped.info)).toBeUndefined();
    expect(stopped.draws()).toBe(0);
    const once = record(1, 0.5);
    expect(jitter(() => 1000, band)(once.info)).toBe(1000);
    expect(once.draws()).toBe(1);
  });

  it('[SPOL-16] jitter rejects malformed ranges and accepts equal bounds', () => {
    const invalid = [
      { min: -0.1, max: 1 },
      { min: 1, max: 0.5 },
      { min: NaN, max: 1 },
      { min: 0, max: NaN },
      { min: 0, max: Infinity },
      { min: Infinity, max: Infinity },
    ];
    for (const range of invalid) {
      expect(() => jitter(() => 1, range)).toThrow(
        new RangeError(
          'jitter needs a finite min of 0 or more and a finite max that is not below min',
        ),
      );
    }
    expect(jitter(() => 3, { min: 1, max: 1 })(record().info)).toBe(3);
  });

  it('[SPOL-17] jitter reads range getters once when it is built [PC-019]', () => {
    let minReads = 0;
    let maxReads = 0;
    const range = {
      get min() {
        minReads += 1;
        return 0;
      },
      get max() {
        maxReads += 1;
        return 1;
      },
    };
    const wrapped = jitter(() => 10, range);
    expect([minReads, maxReads]).toStrictEqual([1, 1]);
    for (const attempt of [1, 2, 3]) {
      wrapped(record(attempt).info);
    }
    expect([minReads, maxReads]).toStrictEqual([1, 1]);
  });

  it('[SPOL-18] the exported defaults match an explicitly configured exponential policy', () => {
    expect(DEFAULT_EXPONENTIAL_FACTOR).toBe(2);
    expect(DEFAULT_EXPONENTIAL_MAX_DELAY).toBe(Infinity);
    const implicit = exponential({ base: 100 });
    const explicit = exponential({
      base: 100,
      factor: DEFAULT_EXPONENTIAL_FACTOR,
      maxDelay: DEFAULT_EXPONENTIAL_MAX_DELAY,
    });
    for (const attempt of [1, 2, 3, 1000]) {
      expect(implicit(record(attempt).info)).toBe(explicit(record(attempt).info));
    }
    expect(implicit(record(1000).info)).toBe(100 * 2 ** 999);
  });
});
