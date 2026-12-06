import { describe, expect, it } from '@rstest/core';
import { thrownBySync } from './support/thrown-by-sync.ts';

const NOT_ERRORS: readonly unknown[] = ['text', 0, null];

describe('thrownBySync', () => {
  it('[new] a thrown Error comes back as the same object', () => {
    const error = new Error('boom');
    expect(
      thrownBySync(() => {
        throw error;
      }),
    ).toBe(error);
  });

  it('[new] a thrown value that is not an Error comes back as it is (a string, 0 and null)', () => {
    for (const value of NOT_ERRORS) {
      expect(
        thrownBySync(() => {
          throw value;
        }),
        String(value),
      ).toBe(value);
    }
  });

  it('[new] a thunk that returns gives undefined', () => {
    expect(thrownBySync(() => 5)).toBeUndefined();
  });

  it('[new] the thunk runs once', () => {
    let returned = 0;
    let thrown = 0;
    thrownBySync(() => {
      returned += 1;
    });
    thrownBySync(() => {
      thrown += 1;
      throw new Error('again');
    });
    expect([returned, thrown]).toEqual([1, 1]);
  });
});
