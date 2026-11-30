/*
Feature: Test-file detection
  As a migration rule author
  I want to know whether a file is a test file
  So that test-only introductions such as fakeClock are used only there

  Scenario: test and spec suffixes
    Given names like a.test.ts and a.spec.tsx
    Then they are test files

  Scenario: test directories
    Given files under test/ or __tests__/ at any depth, including fixtures.ts
    Then they are test files

  Scenario: Windows separators
    Given a path with backslashes under test
    Then it is a test file

  Scenario: ordinary source files
    Given names that merely contain the word test, such as latest.ts or test-utils.ts in src
    Then they are not test files

  Scenario: empty name
    Given an empty file name
    Then it is not a test file

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { isTestFile } from '../../src/kit/test-file.ts';

describe('isTestFile', () => {
  const positive: readonly string[] = [
    'a.test.ts',
    'src/a.test.tsx',
    'src/a.spec.ts',
    'src/a.spec.js',
    'test/fixtures.ts',
    'test/deep/helper.ts',
    'packages/x/test/y.ts',
    'src/__tests__/z.ts',
    'src/test/a.ts',
    'test\\x.ts',
  ];
  for (const name of positive) {
    it(`[kit-phase3] accepts ${name}`, () => {
      expect(isTestFile(name)).toBe(true);
    });
  }

  const negative: readonly string[] = [
    'src/a.ts',
    'src/latest.ts',
    'src/test-utils.ts',
    'src/contest/a.ts',
    'src/spec.ts',
    'src/protest.ts',
    '',
  ];
  for (const name of negative) {
    it(`[kit-phase3] rejects "${name}"`, () => {
      expect(isTestFile(name)).toBe(false);
    });
  }
});
