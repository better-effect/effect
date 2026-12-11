import { describe, expect, it } from '@rstest/core';
import { isEmitted } from '../../src/kit/emitted-names.ts';

describe('isEmitted', () => {
  it('[T-1339] matches the name and its aliases', () => {
    expect(isEmitted('op', 'op')).toBe(true);
    expect(isEmitted('opOp', 'op')).toBe(true);
    expect(isEmitted('opOp12', 'op')).toBe(true);
  });

  it('[T-1339] does not match other names', () => {
    for (const name of ['Op', 'opX', 'fooOp', 'xopOp', '']) {
      expect(isEmitted(name, 'op')).toBe(false);
    }
  });

  it('[T-1339] does not match a value that is not a name', () => {
    for (const value of [undefined, null, 1, {}]) {
      expect(isEmitted(value, 'op')).toBe(false);
    }
  });
});
