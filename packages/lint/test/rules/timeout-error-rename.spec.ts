/*
Feature: lint/timeout-error-rename
  As a team that migrated code to better-effect before the rename
  I want every lint rule and table that names core's deadline failure to say `TimeoutLimitError`
  So that no rule goes blind, no import is added under a name core no longer exports, and the new name is protected

  Governing rules: DL-114 (`Timeout` becomes `TimeoutLimitError { ms }`), S-lint-04 (no false positive without types).
  Depends on T-1503 (PR #220, `no-renamed-api` and its table `kit/renamed-api.ts`): the rewrite of an already
  migrated `Timeout` import is one more row there and is specified by T-1522 once that PR is merged; it is not
  specified here.

  Scenario: no-instanceof-failure judges the core TimeoutLimitError class
    Given `import { TimeoutLimitError } from '@better-effect/core'` and `e instanceof TimeoutLimitError`
    When no-instanceof-failure runs
    Then it reports instanceofFailure with data { name: "TimeoutLimitError" }
    And the fix is `e.name === 'TimeoutLimitError'`

  Scenario: no-instanceof-failure no longer judges a core import named Timeout
    Given `import { Timeout } from '@better-effect/core'` and `e instanceof Timeout`
    When no-instanceof-failure runs
    Then it reports nothing

  Scenario: an aliased TimeoutLimitError is still judged
    Given `import { TimeoutLimitError as Late } from '@better-effect/core'` and `e instanceof Late`
    When no-instanceof-failure runs
    Then it reports instanceofFailure with data { name: "TimeoutLimitError" }

  Scenario: no-tag-class-mismatch exempts TimeoutLimitError as a base by default
    Given the default allowedBases
    Then the list holds "TimeoutLimitError" and "OpFailure" and holds no "Timeout"
    And `class Slow extends TimeoutLimitError {}` is not reported

  Scenario: unique-tag reserves TimeoutLimitError and frees Timeout
    Given two classes `extends Tagged('TimeoutLimitError')` and one `extends Tagged('Timeout')`
    When unique-tag runs
    Then the TimeoutLimitError classes are reported with other "@better-effect/core"
    And the class tagged "Timeout" is not reported

  Scenario: the known-name table lists TimeoutLimitError and not Timeout
    When I read KNOWN_NAMES
    Then one entry is { name: "TimeoutLimitError", from: "@better-effect/core", typeOnly: false }
    And no entry is named "Timeout" from "@better-effect/core"

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { KNOWN_NAMES } from '../../src/mapping.ts';
import { noInstanceofFailureRule } from '../../src/rules/no-instanceof-failure.ts';
import {
  DEFAULT_ALLOWED_BASES,
  noNameClassMismatchRule,
} from '../../src/rules/no-name-class-mismatch.ts';
import { noDuplicateErrorNameRule } from '../../src/rules/no-duplicate-error-name.ts';
import { RESERVED_FAILURE_NAMES } from '../../src/rules/no-duplicate-error-name/reserved-names.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';

const lines = (...rows: string[]): string => rows.join('\n');

describe('lint/timeout-error-rename tables', () => {
  it('[DL-114] no-tag-class-mismatch exempts TimeoutLimitError as a base by default', () => {
    expect(DEFAULT_ALLOWED_BASES).toContain('TimeoutLimitError');
    expect(DEFAULT_ALLOWED_BASES).toContain('OpFailure');
    expect(DEFAULT_ALLOWED_BASES).not.toContain('Timeout');
  });

  it('[DL-114] the reserved failure names hold TimeoutLimitError for core and no longer Timeout', () => {
    expect(RESERVED_FAILURE_NAMES.get('TimeoutLimitError')).toBe('@better-effect/core');
    expect(RESERVED_FAILURE_NAMES.has('Timeout')).toBe(false);
  });

  it('[DL-114] the known-name table lists TimeoutLimitError and not Timeout', () => {
    const fromCore = KNOWN_NAMES.filter((entry) => entry.from === '@better-effect/core');
    expect(fromCore).toContainEqual({
      name: 'TimeoutLimitError',
      from: '@better-effect/core',
      typeOnly: false,
    });
    expect(fromCore.map((entry) => entry.name)).not.toContain('Timeout');
  });
});

const instanceofValid: ValidCase[] = [
  {
    name: '[DL-114] no-instanceof-failure no longer judges a core import named Timeout',
    code: lines(
      "import { Timeout } from '@better-effect/core';",
      'export const isLate = (e: Error): boolean => e instanceof Timeout;',
    ),
  },
];

const instanceofInvalid: InvalidCase[] = [
  {
    name: '[DL-114] no-instanceof-failure judges the core TimeoutLimitError class',
    code: lines(
      "import { TimeoutLimitError } from '@better-effect/core';",
      'export const isLate = (e: TimeoutLimitError): boolean => e instanceof TimeoutLimitError;',
    ),
    errors: [reportAt('instanceofFailure', 2, 58, { name: 'TimeoutLimitError' })],
    output: lines(
      "import { TimeoutLimitError } from '@better-effect/core';",
      "export const isLate = (e: TimeoutLimitError): boolean => e.name === 'TimeoutLimitError';",
    ),
  },
  {
    name: '[DL-114] no-instanceof-failure still judges an aliased TimeoutLimitError',
    code: lines(
      "import { TimeoutLimitError as Late } from '@better-effect/core';",
      'export const isLate = (e: Late): boolean => e instanceof Late;',
    ),
    errors: [reportAt('instanceofFailure', 2, 45, { name: 'Late' })],
    output: lines(
      "import { TimeoutLimitError as Late } from '@better-effect/core';",
      "export const isLate = (e: Late): boolean => e.name === 'TimeoutLimitError';",
    ),
  },
];

runRuleCases(
  'no-instanceof-failure',
  noInstanceofFailureRule,
  { valid: instanceofValid, invalid: instanceofInvalid },
  { hosts: ['eslint', 'oxlint'] },
);

const mismatchValid: ValidCase[] = [
  {
    name: '[DL-114] no-tag-class-mismatch does not report a class that extends TimeoutLimitError',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      'declare class TimeoutLimitError {}',
      'class Slow extends TimeoutLimitError {}',
    ),
  },
];

runRuleCases(
  'no-name-class-mismatch',
  noNameClassMismatchRule,
  { valid: mismatchValid, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);

const uniqueValid: ValidCase[] = [
  {
    name: '[DL-114] unique-tag no longer reserves the tag Timeout',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      "export class Slow extends Tagged('Timeout')<{ ms: number }> {}",
    ),
    filename: 'src/sample.ts',
  },
];

const uniqueInvalid: InvalidCase[] = [
  {
    name: '[DL-114] unique-tag reserves the tag TimeoutLimitError for core',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      "export class Slow extends Tagged('TimeoutLimitError')<{ ms: number }> {}",
      "export class Late extends Tagged('TimeoutLimitError')<{ ms: number }> {}",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 2, 34, {
        tag: 'TimeoutLimitError',
        other: '@better-effect/core',
      }),
      reportAt('duplicateTag', 3, 34, {
        tag: 'TimeoutLimitError',
        other: '@better-effect/core',
      }),
    ],
    output: null,
  },
];

runRuleCases(
  'no-duplicate-error-name',
  noDuplicateErrorNameRule,
  { valid: uniqueValid, invalid: uniqueInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
