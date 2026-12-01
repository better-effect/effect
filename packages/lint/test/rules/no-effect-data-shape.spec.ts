/*
# yagni-effect/no-effect-data-shape

Enforcer rule, phase 3 (catalogue CK-05, migration-automatic P-08 / MR-04; DV-24 family, SP-07). Effect's data types are tagged objects: an `Option` is `{ _tag: 'Some', value }` or `{ _tag: 'None' }`, an `Either` is `{ _tag: 'Left' | 'Right' }`, an `Exit` is `{ _tag: 'Success' | 'Failure' }`. Code that builds or inspects those shapes by hand keeps depending on Effect's data model after the library is gone. better-effect uses plain data: `T | undefined` for a missing value, `Result` (`ok` / `err`) for success or failure, and `{ kind: ... }` for the project's own variants. The replacement depends on the case (SP-07), so the rule reports and never fixes.

Rule contract:
- Severity `error` (catalogue row `no-effect-data-shape`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `none`.
- Message id `effectDataShape`, reported on the string literal that names the shape. Text (catalogue wording refined; the row today says "An Effect data shape (`Data.struct`, `Option`, `Either`) is still used", which describes a different check, T-818 replaces it): "An object or comparison uses an Effect data shape (`_tag` of `'Some'`, `'None'`, `'Left'`, `'Right'`, `'Success'` or `'Failure'`), but better-effect uses plain data. Fix: Use `T | undefined` for a missing value, a `Result` (`ok` / `err`) for success or failure, or `{ kind }` for your own variants".
- The six tag values: `Some`, `None`, `Left`, `Right`, `Success`, `Failure` (exported constant `EFFECT_SHAPE_TAGS`).
- Reported positions (each a string literal or no-substitution template literal equal to one of the six values):
  - the value of a property whose key is `_tag` (a plain identifier, a quoted string, or a bracketed string or placeholder-free template key; not a key computed from a variable) in an object literal;
  - the other side of `===`, `!==`, `==` or `!=` when one side is a member access `<expr>._tag` (either order);
  - the test of a `case` clause of `switch (<expr>._tag)`;
  - the literal type of a property named `_tag` in a type literal or interface (`type Opt = { _tag: 'Some' }`), because the declaration keeps the shape alive.
- Option `allowTags` (string array, exported default `DEFAULT_ALLOW_TAGS = []`): tag values to leave alone, for a project that names its own failures `Failure` or `Success` (for example a `NamedError('Failure')` class). A custom array replaces the default.
- Not reported: other tag values (`'NotFound'`, a project's own failure tags), the key `kind` or any other key, a non-literal tag value (`{ _tag: tag }`), calls of Effect's `Option.some(...)` and similar (`no-effect-import` and the `migrate-*` rules own those), strings equal to a tag outside the positions above, comments.

```gherkin
@rule:no-effect-data-shape @phase3 @catalogue:CK-05 @SP-07 @enforcer
Feature: yagni-effect/no-effect-data-shape

  Background:
    Given the rule "yagni-effect/no-effect-data-shape" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05 @SP-07
  Scenario: an Option literal
    Given the source
      """ts
      const found = { _tag: 'Some', value }
      """
    When the rule runs
    Then it reports effectDataShape at 1:23 covering "'Some'"
    And no fix and no suggestion is offered

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05 @SP-07
  Scenario: all six tag values are recognised in object literals
    Given the source
      """ts
      const a = { _tag: 'None' }
      const b = { _tag: 'Left', left: e }
      const c = { _tag: 'Right', right: v }
      const d = { _tag: 'Success', value: v }
      const e = { _tag: 'Failure', cause: c }
      """
    When the rule runs
    Then it reports effectDataShape at 1:19 covering "'None'"
    And it reports effectDataShape at 2:19 covering "'Left'"
    And it reports effectDataShape at 3:19 covering "'Right'"
    And it reports effectDataShape at 4:19 covering "'Success'"
    And it reports effectDataShape at 5:19 covering "'Failure'"

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05 @SP-07
  Scenario: a quoted key and a template literal value are the same shape
    Given the source
      """ts
      const a = { '_tag': `Some`, value }
      """
    When the rule runs
    Then it reports effectDataShape at 1:21 covering "`Some`"

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05 @SP-07
  Scenario: a comparison of the tag
    Given the source
      """ts
      if (x._tag === 'Left') handle(x.left)
      """
    When the rule runs
    Then it reports effectDataShape at 1:16 covering "'Left'"

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05 @SP-07
  Scenario: every comparison operator and either operand order
    Given the source
      """ts
      const a = x._tag !== 'Right'
      const b = 'Some' == x._tag
      const c = 'None' != x._tag
      """
    When the rule runs
    Then it reports effectDataShape at 1:22 covering "'Right'"
    And it reports effectDataShape at 2:11 covering "'Some'"
    And it reports effectDataShape at 3:11 covering "'None'"

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05 @SP-07
  Scenario: a switch on the tag reports each shape case
    Given the source
      """ts
      switch (exit._tag) {
        case 'Success':
          return exit.value
        case 'Failure':
          return fallback
        case 'NotFound':
          return other
      }
      """
    When the rule runs
    Then it reports effectDataShape at 2:8 covering "'Success'"
    And it reports effectDataShape at 4:8 covering "'Failure'"
    And it does not report the 'NotFound' case

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05 @SP-07
  Scenario: a declared type that keeps the shape alive
    Given the source
      """ts
      type Maybe = { _tag: 'Some'; value: number } | { _tag: 'None' }
      interface Done { _tag: 'Success' }
      """
    When the rule runs
    Then it reports effectDataShape at 1:22 covering "'Some'"
    And it reports effectDataShape at 1:56 covering "'None'"
    And it reports effectDataShape at 2:24 covering "'Success'"

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05
  Scenario: a failure tag of the project is valid
    Given the source
      """ts
      const e = { _tag: 'NotFound' }
      if (err._tag === 'NotFound') retry()
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05
  Scenario: plain kind variants are valid
    Given the source
      """ts
      const a = { kind: 'some', value }
      const b = { kind: 'Left' }
      if (x.kind === 'Left') handle()
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05
  Scenario: a non-literal tag and a string outside the shape positions are valid
    Given the source
      """ts
      const a = { _tag: tag }
      const label = 'Some'
      const b = { name: 'Left', title: 'Failure' }
      log('Success')
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05
  Scenario: Effect constructors are left to the import and migration rules
    Given "Option" is imported from "effect"
    And the source
      """ts
      const a = Option.some(1)
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05
  Scenario: shape text in a comment is valid
    Given the source
      """ts
      // { _tag: 'Some', value }
      const x = 1
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05 @SP-07
  Scenario: allowTags exempts the project's own tag with the same name
    Given the rule option { allowTags: ['Failure'] }
    And the source
      """ts
      class Failure extends NamedError('Failure')<{}> {}
      const a = { _tag: 'Failure' }
      const b = { _tag: 'Some' }
      """
    When the rule runs
    Then it reports effectDataShape at 3:19 covering "'Some'"
    And it does not report line 2

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { allowTags: 'Failure' }
    When the rule is configured
    Then the host reports a configuration error for the rule schema

  @fix:none @rule:no-effect-data-shape @phase3 @catalogue:CK-05 @SP-07
  Scenario: identical results on all hosts, no type information, idempotent
    Given the source
      """ts
      const a = { _tag: 'Some', value }
      """
    When the rule runs on oxlint, on ESLint without a type-aware parser and on rslint
    Then every host reports effectDataShape at 1:19 covering "'Some'" with the same message text
    And no host crashes or needs type information
    And running the rule again on the unchanged source gives the same report
    And the output of a --fix run equals the source, because the rule has no fix

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import {
  DEFAULT_ALLOW_TAGS,
  EFFECT_SHAPE_TAGS,
  noEffectDataShapeRule,
} from '../../src/rules/no-effect-data-shape.ts';

// The rule has no fix and no suggestion (`output: null`, no `suggestions` key). The feature shows plain sources
// without imports; a case that needs a line around its source (the `switch` returns, so it sits in a function)
// prepends `head` and appends `tail`; the positions below are the feature's positions shifted by the head length.
// The option scenario runs through the ESLint `Linter` (`support/options.ts`). Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');

type Pos = readonly [line: number, column: number];

function valid1(name: string, body: readonly string[], head: readonly string[] = []): ValidCase {
  return {
    name: `[no-effect-data-shape] ${name}`,
    code: lines(...head, ...body),
  };
}

function invalid1(
  name: string,
  body: readonly string[],
  at: readonly Pos[],
  extra: {
    readonly head?: readonly string[];
    readonly tail?: readonly string[];
    readonly options?: unknown[];
  } = {},
): InvalidCase {
  const head = extra.head ?? [];
  return {
    name: `[no-effect-data-shape] ${name}`,
    code: lines(...head, ...body, ...(extra.tail ?? [])),
    ...(extra.options === undefined ? {} : { options: extra.options }),
    errors: at.map(([line, column]) => reportAt('effectDataShape', head.length + line, column)),
    output: null,
  };
}

const valid: ValidCase[] = [
  valid1('a failure tag of the project is valid', [
    "const e = { _tag: 'NotFound' }",
    "if (err._tag === 'NotFound') retry()",
  ]),
  valid1('plain kind variants are valid', [
    "const a = { kind: 'some', value }",
    "const b = { kind: 'Left' }",
    "if (x.kind === 'Left') handle()",
  ]),
  valid1('a non-literal tag and a string outside the shape positions are valid', [
    'const a = { _tag: tag }',
    "const label = 'Some'",
    "const b = { name: 'Left', title: 'Failure' }",
    "log('Success')",
  ]),
  valid1(
    'Effect constructors are left to the import and migration rules',
    ['const a = Option.some(1)'],
    ["import { Option } from 'effect';"],
  ),
  valid1('shape text in a comment is valid', ["// { _tag: 'Some', value }", 'const x = 1']),
];

const invalid: InvalidCase[] = [
  invalid1('an Option literal', ["const found = { _tag: 'Some', value }"], [[1, 23]]),
  invalid1(
    'all six tag values are recognised in object literals',
    [
      "const a = { _tag: 'None' }",
      "const b = { _tag: 'Left', left: e }",
      "const c = { _tag: 'Right', right: v }",
      "const d = { _tag: 'Success', value: v }",
      "const e = { _tag: 'Failure', cause: c }",
    ],
    [
      [1, 19],
      [2, 19],
      [3, 19],
      [4, 19],
      [5, 19],
    ],
  ),
  invalid1(
    'a quoted key and a template literal value are the same shape',
    ["const a = { '_tag': `Some`, value }"],
    [[1, 21]],
  ),
  invalid1('a comparison of the tag', ["if (x._tag === 'Left') handle(x.left)"], [[1, 16]]),
  invalid1(
    'every comparison operator and either operand order',
    ["const a = x._tag !== 'Right'", "const b = 'Some' == x._tag", "const c = 'None' != x._tag"],
    [
      [1, 22],
      [2, 11],
      [3, 11],
    ],
  ),
  invalid1(
    'a switch on the tag reports each shape case',
    [
      'switch (exit._tag) {',
      "  case 'Success':",
      '    return exit.value',
      "  case 'Failure':",
      '    return fallback',
      "  case 'NotFound':",
      '    return other',
      '}',
    ],
    [
      [2, 8],
      [4, 8],
    ],
    { head: ['function f(exit: unknown) {'], tail: ['}'] },
  ),
  invalid1(
    'a declared type that keeps the shape alive',
    [
      "type Maybe = { _tag: 'Some'; value: number } | { _tag: 'None' }",
      "interface Done { _tag: 'Success' }",
    ],
    [
      [1, 22],
      [1, 56],
      [2, 24],
    ],
  ),
  invalid1(
    "allowTags exempts the project's own tag with the same name",
    [
      "class Failure extends NamedError('Failure')<{}> {}",
      "const a = { _tag: 'Failure' }",
      "const b = { _tag: 'Some' }",
    ],
    [[3, 19]],
    { options: [{ allowTags: ['Failure'] }] },
  ),
  invalid1(
    'identical results on all hosts, no type information, idempotent',
    ["const a = { _tag: 'Some', value }"],
    [[1, 19]],
  ),
];

runRuleCases(
  'no-effect-data-shape',
  noEffectDataShapeRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-effect-data-shape options', () => {
  it('[no-effect-data-shape] the exported constants are the documented ones', () => {
    expect(EFFECT_SHAPE_TAGS).toEqual(['Some', 'None', 'Left', 'Right', 'Success', 'Failure']);
    expect(DEFAULT_ALLOW_TAGS).toEqual([]);
  });

  it('[no-effect-data-shape] a valid option value is accepted', () => {
    expect(
      acceptsOptions('no-effect-data-shape', noEffectDataShapeRule, [{ allowTags: ['Failure'] }]),
    ).toBe(true);
  });

  it('[no-effect-data-shape] an invalid option value is rejected by the schema', () => {
    expect(
      acceptsOptions('no-effect-data-shape', noEffectDataShapeRule, [{ allowTags: 'Failure' }]),
    ).toBe(false);
  });
});
