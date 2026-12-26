import { describe, expect, it } from '@rstest/core';
import { describeReceived } from '../src/internal/describe-received.ts';
import { hostileObject } from './support/untyped-options.ts';

describe('kernel/describe-received', () => {
  it('[DSC-01] a string shows as its quoted value, the empty string too @DL-388', () => {
    expect(describeReceived('fast')).toBe("'fast'");
    expect(describeReceived('')).toBe("''");
  });

  it('[DSC-02] a number shows as its decimal text, including NaN and Infinity @DL-388', () => {
    expect(describeReceived(5)).toBe('5');
    expect(describeReceived(-1.5)).toBe('-1.5');
    expect(describeReceived(Number.NaN)).toBe('NaN');
    expect(describeReceived(Number.POSITIVE_INFINITY)).toBe('Infinity');
  });

  it('[DSC-03] null shows null, and every other value shows only its type @DL-388', () => {
    const rows: readonly (readonly [unknown, string])[] = [
      [null, 'null'],
      [undefined, 'undefined'],
      [true, 'boolean'],
      [1n, 'bigint'],
      [Symbol('x'), 'symbol'],
      [() => 'fast', 'function'],
      [['fast'], 'object'],
      [{}, 'object'],
    ];
    for (const [value, shown] of rows) {
      expect(describeReceived(value)).toBe(shown);
    }
  });

  it('[DSC-04] an object with its own toString and Symbol.toPrimitive shows only object and neither method runs @DL-388', () => {
    const hostile = hostileObject();
    expect(describeReceived(hostile.value)).toBe('object');
    expect(hostile.calls()).toBe(0);
  });
});
