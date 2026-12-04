/*
@lint @catalogue:39 @DL-122 @QG-10-G1
Feature: @better-effect/no-generic-error
  As an author of application code
  I want every bare `Error` that non-test code builds reported
  So that each error we create has a name to recover by and typed fields

  Governing rules: DL-122; lint plan §3.2 row 39; catalogue error, syntax, fix `none` (owner decision Q36: no fix; the `check --fix` AI step names the class), letter `flag` (in no preset) until #611.
  Judged: `new Error(...)` and `Error(...)` where `Error` is the global binding, anywhere in a file that is not a test, op bodies included. A declaration that only names a type (a type alias or an interface called `Error`) leaves that binding global. The global binding is found also where its reference sits outside the innermost scope of the node, as in a `switch` discriminant or a decorator.
  Not judged: a `NamedError` subclass, declared in the file or imported; platform error types such as `TypeError`, `AggregateError`, `RangeError` and `DOMException`; a local value named `Error` (a class of the file, an import, a parameter, a variable); test files; and uses of `Error` that build nothing (`instanceof`, a type annotation, a static member call, `extends`).
  Together with `no-throw-in-op`: this rule has no exemption for op bodies. A `throw new Error(...)` directly in an op body gets one report from each rule, on different nodes, and either fix clears both.
  Report: message id `genericError`, no data, on the `new` or call expression. No fix and no suggestion.

  Background:
    Given the rule `no-generic-error` is enabled at severity error
    And the file under lint is `src/sample.ts` unless a scenario names another
    And `op`, `fail`, `unreachable` and `NamedError` come from `@better-effect/core`

  @DL-122 @fix:none
  Scenario: a bare Error handed to `fail` in an op body is reported
    Given `return fail(new Error('x'))` inside an `op()(...)` body
    Then it reports one `genericError` on the `new Error('x')` expression

  @DL-122 @fix:none
  Scenario: a bare Error thrown by a plain function is reported
    Given `throw new Error('x')` in an exported function that is not an op body
    Then it reports one `genericError` on the `new Error('x')` expression

  @DL-122 @fix:none
  Scenario: `Error` called without `new` is reported
    Given `Promise.reject(Error('x'))`
    Then it reports one `genericError` on the call `Error('x')`

  @DL-122 @fix:none
  Scenario: a throw in a callback nested in an op body is reported
    Given `items.map(() => { throw new Error('x') })` inside an op body
    Then it reports one `genericError` on the `new Error('x')` expression

  @DL-122 @Q86 @fix:none
  Scenario: [regression] a bare Error in a switch discriminant is reported
    Given `switch (new Error('x').message) { default: break; }` inside an exported function
    Then it reports one `genericError` on the `new Error('x')` expression

  @DL-122 @Q86 @fix:none
  Scenario: [regression] a bare Error in a class decorator is reported
    Given `declare const dec: (value: unknown) => (...args: unknown[]) => void;`
    And `@dec(new Error('x'))` on an exported class
    Then it reports one `genericError` on the `new Error('x')` expression

  @DL-122 @Q86 @fix:none
  Scenario: [regression] a bare Error in a parameter decorator is reported
    Given the same `dec`
    And an exported class with the method `run(@dec(new Error('x')) p: string) { return p; }`
    Then it reports one `genericError` on the `new Error('x')` expression

  @DL-122 @fix:none
  Scenario: a bare Error thrown directly in an op body is reported when the rule runs alone
    Given line 1 `import { op } from '@better-effect/core';`
    And line 2 `export const check = op()(async () => { throw new Error('x'); });`
    When `no-generic-error` runs alone
    Then it reports one `genericError` on `new Error('x')`

  @DL-122 @fix:none
  Scenario: with `no-throw-in-op` on, the same throw gets one report from each rule
    Given the same two lines
    When ESLint runs `no-generic-error` and `no-throw-in-op` together
    Then there are exactly two messages and none of them is fatal
    And `no-throw-in-op` reports `throwInOp` on the `throw`, at line 2, column 41
    And `no-generic-error` reports `genericError` on `new Error('x')`, at line 2, column 47

  @DL-122 @fix:none
  Scenario: valid, the `unreachable` form of that throw
    Given `return unreachable('x');` inside an op body, as the `callUnreachable` suggestion of `no-throw-in-op` writes it
    Then nothing is reported

  @DL-122 @fix:none
  Scenario: valid, a NamedError subclass declared in the file or imported
    Given `class NotFound extends NamedError('NotFound') {}` in the file, or `import { NotFound } from './errors.ts'`
    And `fail(new NotFound({ id }))` and `throw new NotFound({ id })`
    Then nothing is reported

  @DL-122 @fix:none
  Scenario: valid, the platform error types
    Given `new TypeError('x')`, `new AggregateError([], 'x')`, `new RangeError('x')` and `new DOMException('x', 'AbortError')`
    Then nothing is reported

  @DL-122 @fix:none
  Scenario: valid, a local binding named Error
    Given `new Error('x')` where `Error` is a class declared in the file, an imported `Error`, or a parameter `Error`
    Then nothing is reported

  @DL-122 @Q86 @fix:none
  Scenario: [regression] valid, a local Error in a switch discriminant and in decorators
    Given a file that declares its own `class Error`
    And builds it with `new Error()` in a `switch` discriminant, a class decorator and a parameter decorator
    Then nothing is reported

  @DL-122 @PC-045 @fix:none
  Scenario: a type alias named Error does not hide the global
    Given line 1 `type Error = { code: string };`
    And line 2 `export const failure = new Error('x');`
    Then it reports one `genericError` on `new Error('x')`

  @DL-122 @PC-045 @fix:none
  Scenario: an interface named Error does not hide the global
    Given line 1 `interface Error { code: string }`
    And line 2 `export const failure = Error('x');`
    Then it reports one `genericError` on the call `Error('x')`

  @DL-122 @PC-045 @fix:none
  Scenario: an interface named Error in a script does not hide the global
    Given line 1 `interface Error { code: string }`
    And line 2 `const failure = Error('x');`
    When ESLint reads the file as a script, where the interface joins the global name
    Then there is exactly one message and it is not fatal
    And it is `genericError` on the call `Error('x')`, at line 2, column 17

  @DL-122 @Q86 @fix:none
  Scenario: [regression] valid, a local value named Error beside a type of that name
    Given a type alias `Error` in the file and a function whose own variable `Error` is constructed
    Or a class `Error` and an interface `Error` declared side by side, and the class constructed
    Then nothing is reported

  @DL-122 @Q86 @fix:none
  Scenario: [regression] valid, a variable named Error in a script
    Given line 1 `var Error = function () {};`
    And line 2 `const made = new Error('x');`
    When ESLint reads the file as a script
    Then there is no message

  @DL-122 @fix:none
  Scenario: valid, test files are exempt
    Given the plain function that throws `new Error('x')`
    And the file under lint is `src/user.spec.ts`, `src/user.test.ts`, `test/helpers.ts` or `src/__tests__/user.ts`
    Then nothing is reported

  @DL-122 @fix:none
  Scenario: valid, uses of Error that build nothing
    Given `value instanceof Error`, `let failure: Error`, `Error.captureStackTrace(this)` and `class Bad extends Error {}`
    Then nothing is reported (a direct `extends Error` belongs to `no-name-class-mismatch`)

  @DL-122 @Q86 @Q89.7 @fix:none
  Scenario: [regression] the options schema rejects any option
    Given a probe with the metadata of the rule and a visitor that does nothing, so the rule body plays no part
    When ESLint loads the probe with the option `{ allow: ['Error'] }`
    Then ESLint refuses it with its schema error: the rule should not have more than 0 items
    And when ESLint loads the probe with no option, it accepts the configuration

  @DL-122 @Q89.7 @fix:none
  Scenario: the rule loads with no options
    Given the real rule
    When ESLint loads it with no option
    Then ESLint accepts the configuration

  @DL-122 @Q36 @fix:none
  Scenario: the catalogue row
    Given the catalogue row `no-generic-error`
    Then it is an enforce row with severity error, needs `syntax`, fix `none`, engine `L1`, status built, in no preset, citing lint-and-tooling-plan §3.2 #39
    And its only message id is `genericError`
    And what is exactly "A bare `new Error(...)` in app code has no name to recover by and no typed fields"
    And fix is exactly "Declare a named class, `class X extends NamedError('X')<{ ... }> {}`, and `fail(new X(...))`; platform `TypeError` / `AggregateError` stay allowed, and tests are exempt"
    And the message checks of the catalogue pass for it

  @DL-122 @fix:none
  Scenario: registered in the plugin and in no preset
    Given the loaded plugin
    Then `no-generic-error` is a registered rule and a member of `RuleName`
    And no generated preset and neither oxlint JSON preset holds `@better-effect/no-generic-error`
    And apart from `explicit-return-type` it is the only built row left out of every preset, until #611

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { presets, renderOxlintPreset } from '../../src/presets.ts';
import { rowOf } from '../../src/catalogue.ts';
import { rules } from '../../src/rules/index.ts';
import { noGenericErrorRule } from '../../src/rules/no-generic-error.ts';
import { noThrowInOpRule } from '../../src/rules/no-throw-in-op.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions, eslintMessages, optionsError } from '../support/options.ts';

const PRESET_DIR = path.resolve(import.meta.dirname, '../../presets/oxlint');

const lines = (...rows: string[]): string => rows.join('\n');

/** The file under lint when a scenario names no other. */
const SAMPLE_FILE = 'src/sample.ts';

const OP = "import { op } from '@better-effect/core';";

const PLAIN_THROW = lines('export function check() {', "  throw new Error('x');", '}');

const OP_BODY_THROW = lines(
  OP,
  "export const check = op()(async () => { throw new Error('x'); });",
);

/** The `declare` line of the decorator factory that the decorator scenarios use. */
const DEC = 'declare const dec: (value: unknown) => (...args: unknown[]) => void;';

/** The probe of the options scenario. Spread before any host adds `create` to the real rule. */
const schemaProbe: YagniRule = { ...noGenericErrorRule, createOnce: () => ({}) };

/** ESLint reading a file as a script, where top-level declarations join the global scope. */
const SCRIPT: Linter.LanguageOptions = { parser: tseslint.parser, sourceType: 'script' };

/** What ESLint says about `code` read as a script, one entry per message. */
function scriptMessages(code: string): readonly Partial<Linter.LintMessage>[] {
  return eslintMessages({ 'no-generic-error': noGenericErrorRule }, code, SAMPLE_FILE, SCRIPT).map(
    ({ messageId, line, column, fatal }) => ({ messageId, line, column, fatal }),
  );
}

function accepted(scenario: string, code: string, filename: string = SAMPLE_FILE): ValidCase {
  return { name: `[no-generic-error] ${scenario}`, code, filename };
}

function reported(scenario: string, code: string, line: number, column: number): InvalidCase {
  return {
    name: `[no-generic-error] ${scenario}`,
    code,
    filename: SAMPLE_FILE,
    errors: [reportAt('genericError', line, column)],
    output: null,
  };
}

const invalid: readonly InvalidCase[] = [
  reported(
    'a bare Error handed to `fail` in an op body is reported',
    lines(
      "import { fail, op } from '@better-effect/core';",
      'export const check = op()(async () => {',
      "  return fail(new Error('x'));",
      '});',
    ),
    3,
    15,
  ),
  reported('a bare Error thrown by a plain function is reported', PLAIN_THROW, 2, 9),
  reported(
    '`Error` called without `new` is reported',
    "export const rejected = Promise.reject(Error('x'));",
    1,
    40,
  ),
  reported(
    'a throw in a callback nested in an op body is reported',
    lines(
      OP,
      'export const check = (items) => op()(async () => {',
      '  return items.map(() => {',
      "    throw new Error('x');",
      '  });',
      '});',
    ),
    4,
    11,
  ),
  reported(
    '[regression] a bare Error in a switch discriminant is reported',
    lines(
      'export function check() {',
      "  switch (new Error('x').message) { default: break; }",
      '}',
    ),
    2,
    11,
  ),
  reported(
    '[regression] a bare Error in a class decorator is reported',
    lines(DEC, "@dec(new Error('x')) export class Sample {}"),
    2,
    6,
  ),
  reported(
    '[regression] a bare Error in a parameter decorator is reported',
    lines(DEC, 'export class Sample {', "  run(@dec(new Error('x')) p: string) { return p; }", '}'),
    3,
    12,
  ),
  reported(
    'a bare Error thrown directly in an op body is reported when the rule runs alone',
    OP_BODY_THROW,
    2,
    47,
  ),
  reported(
    'a type alias named Error does not hide the global',
    lines('type Error = { code: string };', "export const failure = new Error('x');"),
    2,
    24,
  ),
  reported(
    'an interface named Error does not hide the global',
    lines('interface Error { code: string }', "export const failure = Error('x');"),
    2,
    24,
  ),
];

const valid: readonly ValidCase[] = [
  accepted(
    'valid, the `unreachable` form of that throw',
    lines(
      "import { op, unreachable } from '@better-effect/core';",
      'export const check = op()(async () => {',
      "  return unreachable('x');",
      '});',
    ),
  ),
  accepted(
    'valid, a NamedError subclass declared in the file or imported (declared)',
    lines(
      "import { NamedError, fail } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound') {}",
      'export const missing = (id) => fail(new NotFound({ id }));',
      'export function check(id) {',
      '  throw new NotFound({ id });',
      '}',
    ),
  ),
  accepted(
    'valid, a NamedError subclass declared in the file or imported (imported)',
    lines(
      "import { fail } from '@better-effect/core';",
      "import { NotFound } from './errors.ts';",
      'export const missing = (id) => fail(new NotFound({ id }));',
      'export function check(id) {',
      '  throw new NotFound({ id });',
      '}',
    ),
  ),
  accepted(
    'valid, the platform error types',
    lines(
      'export function check(kind) {',
      "  if (kind === 1) throw new TypeError('x');",
      "  if (kind === 2) throw new AggregateError([], 'x');",
      "  if (kind === 3) throw new RangeError('x');",
      "  throw new DOMException('x', 'AbortError');",
      '}',
    ),
  ),
  accepted(
    'valid, a local binding named Error (a class of the file)',
    lines(
      'class Error {',
      '  constructor(text) {',
      '    this.text = text;',
      '  }',
      '}',
      "export const made = new Error('x');",
    ),
  ),
  accepted(
    'valid, a local binding named Error (an import)',
    lines("import { Error } from './errors.ts';", "export const made = new Error('x');"),
  ),
  accepted(
    'valid, a local binding named Error (a parameter)',
    lines('export function make(Error) {', "  return new Error('x');", '}'),
  ),
  accepted(
    '[regression] valid, a local Error in a switch discriminant and in decorators',
    lines(
      DEC,
      'class Error {}',
      'export function check() {',
      '  switch (new Error()) { default: break; }',
      '}',
      '@dec(new Error()) export class Sample {',
      '  run(@dec(new Error()) p: string) { return p; }',
      '}',
    ),
  ),
  accepted(
    '[regression] valid, a local value named Error beside a type of that name (a variable)',
    lines(
      'type Error = { code: string };',
      'export function make() {',
      '  const Error = function (text) {',
      '    this.code = text;',
      '  };',
      "  return new Error('x');",
      '}',
    ),
  ),
  accepted(
    '[regression] valid, a local value named Error beside a type of that name (a merged class)',
    lines('interface Error { code: string }', 'class Error {}', 'export const made = new Error();'),
  ),
  ...['src/user.spec.ts', 'src/user.test.ts', 'test/helpers.ts', 'src/__tests__/user.ts'].map(
    (filename) => accepted(`valid, test files are exempt (${filename})`, PLAIN_THROW, filename),
  ),
  accepted(
    'valid, uses of Error that build nothing',
    lines(
      'export function check(value) {',
      '  let failure: Error;',
      '  if (value instanceof Error) failure = value;',
      '  return failure;',
      '}',
      'export class Bad extends Error {',
      '  constructor() {',
      "    super('x');",
      '    Error.captureStackTrace(this);',
      '  }',
      '}',
    ),
  ),
];

runRuleCases(
  'no-generic-error',
  noGenericErrorRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-generic-error beyond the case table', () => {
  it('[no-generic-error] with `no-throw-in-op` on, the same throw gets one report from each rule', () => {
    const messages = eslintMessages(
      { 'no-generic-error': noGenericErrorRule, 'no-throw-in-op': noThrowInOpRule },
      OP_BODY_THROW,
      'src/check.ts',
    );
    expect(messages.filter((message) => message.fatal === true)).toEqual([]);
    expect(
      messages.map(({ ruleId, messageId, line, column }) => ({ ruleId, messageId, line, column })),
    ).toEqual([
      { ruleId: 'h/no-throw-in-op', messageId: 'throwInOp', line: 2, column: 41 },
      { ruleId: 'h/no-generic-error', messageId: 'genericError', line: 2, column: 47 },
    ]);
  });

  it('[no-generic-error] an interface named Error in a script does not hide the global', () => {
    expect(
      scriptMessages(lines('interface Error { code: string }', "const failure = Error('x');")),
    ).toEqual([{ messageId: 'genericError', line: 2, column: 17, fatal: undefined }]);
  });

  it('[no-generic-error] [regression] valid, a variable named Error in a script', () => {
    expect(
      scriptMessages(lines('var Error = function () {};', "const made = new Error('x');")),
    ).toEqual([]);
  });

  it('[no-generic-error] [regression] the options schema rejects any option', () => {
    expect(optionsError('no-generic-error', schemaProbe, [{ allow: ['Error'] }])).toMatch(
      /should NOT have more than 0 items/,
    );
    expect(optionsError('no-generic-error', schemaProbe, [])).toBeUndefined();
  });

  it('[no-generic-error] the rule loads with no options', () => {
    expect(acceptsOptions('no-generic-error', noGenericErrorRule, [])).toBe(true);
  });

  it('[no-generic-error] is registered, at error in recommended, strict, migrate-from-effect and internal, in both oxlint JSON presets, and not in typed', () => {
    expect(rules['no-generic-error']).toBe(noGenericErrorRule);
    expect(rowOf('no-generic-error')?.presets).toEqual([
      'recommended',
      'strict',
      'migrate-from-effect',
    ]);
    for (const name of ['recommended', 'strict', 'migrate-from-effect', 'internal'] as const)
      expect(presets[name]['@better-effect/no-generic-error'], name).toBe('error');
    expect(Object.keys(presets.typed)).not.toContain('@better-effect/no-generic-error');
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      expect(renderOxlintPreset(name), name).toContain(
        '"@better-effect/no-generic-error": "error"',
      );
      expect(readFileSync(path.join(PRESET_DIR, `${name}.json`), 'utf8'), name).toContain(
        '"@better-effect/no-generic-error": "error"',
      );
    }
  });
});
