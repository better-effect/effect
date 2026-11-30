/*
Feature: a recognizer accepts the alias as the name (T-1339)
  As a migrate rule that reads text a fixer wrote in an earlier pass
  I want isEmitted(name, base) to accept the name and its aliases
  So that an op written as `opOp` is still an op

  Scenario: the name and its aliases match
    Given the base `op`
    Then `op`, `opOp` and `opOp12` match

  Scenario: other names do not match (invalid)
    Given the base `op`
    Then `Op`, `opX`, `fooOp`, `xopOp` and the empty string do not match

  Scenario: a value that is not a name does not match (exceptional)
    Given undefined, null, a number or an object
    Then isEmitted is false for each

Unit tests are generated from this BDD description.
*/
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
