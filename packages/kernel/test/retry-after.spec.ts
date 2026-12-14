import { describe, expect, it } from '@rstest/core';
import { panic } from '../src/panic.ts';
import { retryAfterOf } from '../src/internal/retry-after.ts';

describe('retryAfterOf', () => {
  it('[RH-01] a failure with a positive finite retryAfter gives that wait unchanged', () => {
    expect(retryAfterOf({ retryAfter: 250 })).toBe(250);
    expect(retryAfterOf({ retryAfter: 0.5 })).toBe(0.5);
    expect(retryAfterOf(Object.assign(new Error('busy'), { retryAfter: 1000 }))).toBe(1000);
  });

  it('[RH-02] zero, negative, NaN, infinite or non-number hints give 0', () => {
    for (const retryAfter of [0, -0, -5, Number.NaN, Infinity, -Infinity, '100', 100n, null]) {
      expect(retryAfterOf({ retryAfter }), String(retryAfter)).toBe(0);
    }
  });

  it('[RH-03] a failure that is not an object, or has no hint, gives 0', () => {
    for (const [index, failure] of [
      undefined,
      null,
      'busy',
      42,
      {},
      new Error('busy'),
      () => 1,
    ].entries()) {
      expect(retryAfterOf(failure), `case ${String(index)}`).toBe(0);
    }
  });

  it('[RH-04] a hint getter that throws makes retryAfterOf throw the same error', () => {
    const boom = new Error('getter failed');
    const failure = Object.defineProperty({}, 'retryAfter', {
      get(): never {
        return panic(boom);
      },
    });
    expect(() => retryAfterOf(failure)).toThrow(boom);
  });
});
