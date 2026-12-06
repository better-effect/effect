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
    expect(messages.filter((message) => message.fatal === true)).toStrictEqual([]);
    expect(
      messages.map(({ ruleId, messageId, line, column }) => ({ ruleId, messageId, line, column })),
    ).toStrictEqual([
      { ruleId: 'h/no-throw-in-op', messageId: 'throwInOp', line: 2, column: 41 },
      { ruleId: 'h/no-generic-error', messageId: 'genericError', line: 2, column: 47 },
    ]);
  });

  it('[no-generic-error] an interface named Error in a script does not hide the global', () => {
    expect(
      scriptMessages(lines('interface Error { code: string }', "const failure = Error('x');")),
    ).toStrictEqual([{ messageId: 'genericError', line: 2, column: 17, fatal: undefined }]);
  });

  it('[no-generic-error] [regression] valid, a variable named Error in a script', () => {
    expect(
      scriptMessages(lines('var Error = function () {};', "const made = new Error('x');")),
    ).toStrictEqual([]);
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
    expect(rowOf('no-generic-error')?.presets).toStrictEqual([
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
