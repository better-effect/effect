import { describe, expect, it } from '@rstest/core';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { presets, renderOxlintPreset } from '../../src/presets.ts';
import type { PresetRules } from '../../src/presets.ts';
import { rowOf } from '../../src/catalogue.ts';
import { rules } from '../../src/rules/index.ts';
import { PLATFORM_ERROR_CLASSES, noGenericErrorRule } from '../../src/rules/no-generic-error.ts';
import { noThrowInOpRule } from '../../src/rules/no-throw-in-op.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions, eslintMessages, optionsError } from '../support/options.ts';

const PRESET_DIR = path.resolve(import.meta.dirname, '../../presets/oxlint');

const lines = (...rows: string[]): string => rows.join('\n');

const SAMPLE_FILE = 'src/sample.ts';

const OP = "import { op } from '@better-effect/core';";

const PLAIN_THROW = lines('export function check() {', "  throw new Error('x');", '}');

const OP_BODY_THROW = lines(
  OP,
  "export const check = op()(async () => { throw new Error('x'); });",
);

const DEC = 'declare const dec: (value: unknown) => (...args: unknown[]) => void;';

const schemaProbe: YagniRule = { ...noGenericErrorRule, createOnce: () => ({}) };

const SCRIPT: Linter.LanguageOptions = { parser: tseslint.parser, sourceType: 'script' };

function scriptMessages(code: string): readonly Partial<Linter.LintMessage>[] {
  return eslintMessages({ 'no-generic-error': noGenericErrorRule }, code, SAMPLE_FILE, SCRIPT).map(
    ({ messageId, line, column, fatal }) => ({ messageId, line, column, fatal }),
  );
}

function accepted(scenario: string, code: string, filename: string = SAMPLE_FILE): ValidCase {
  return { name: `[no-generic-error] ${scenario}`, code, filename };
}

function reported(
  scenario: string,
  code: string,
  line: number,
  column: number,
  filename: string = SAMPLE_FILE,
): InvalidCase {
  return {
    name: `[no-generic-error] ${scenario}`,
    code,
    filename,
    errors: [reportAt('genericError', line, column)],
    output: null,
  };
}

interface ClassReport {
  readonly line: number;
  readonly column: number;
  readonly name: string;
  readonly base: string;
}

function reportedClasses(
  scenario: string,
  code: string,
  found: readonly ClassReport[],
  filename: string = SAMPLE_FILE,
): InvalidCase {
  return {
    name: `[no-generic-error] ${scenario}`,
    code,
    filename,
    errors: found.map(({ line, column, name, base }) =>
      reportAt('platformErrorSubclass', line, column, { name, base }),
    ),
    output: null,
  };
}

function reportedClass(
  scenario: string,
  code: string,
  line: number,
  column: number,
  name: string,
  base: string,
  filename: string = SAMPLE_FILE,
): InvalidCase {
  return reportedClasses(scenario, code, [{ line, column, name, base }], filename);
}

const PLATFORM_BASES = [
  'TypeError',
  'RangeError',
  'EvalError',
  'ReferenceError',
  'SyntaxError',
  'URIError',
  'AggregateError',
  'DOMException',
  'SuppressedError',
] as const;

const FAILED_CLASS = (base: string): string => `export class Failed extends ${base} {}`;

const KERNEL_SCOPE_FILE = 'packages/kernel/src/scope.ts';
const KERNEL_OPTIONS: unknown[] = [{ kernelDirs: ['packages/kernel'] }];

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
  reportedClass(
    'a class that extends Error is reported at the class keyword',
    FAILED_CLASS('Error'),
    1,
    8,
    'Failed',
    'Error',
  ),
  ...PLATFORM_BASES.map((base) =>
    reportedClass(
      `a class that extends ${base} is reported`,
      FAILED_CLASS(base),
      1,
      8,
      'Failed',
      base,
    ),
  ),
  reportedClass(
    'a class that extends globalThis.Error is reported with the base as written',
    FAILED_CLASS('globalThis.Error'),
    1,
    8,
    'Failed',
    'globalThis.Error',
  ),
  reportedClass(
    'a class that extends self.TypeError is reported with the base as written',
    FAILED_CLASS('self.TypeError'),
    1,
    8,
    'Failed',
    'self.TypeError',
  ),
  reportedClass(
    'a class expression held in a constant takes the constant name',
    'export const Failure = class extends Error {};',
    1,
    24,
    'Failure',
    'Error',
  ),
  reportedClass(
    'an unnamed default export class gets the name UnnamedError',
    'export default class extends Error {}',
    1,
    16,
    'UnnamedError',
    'Error',
  ),
  reportedClass(
    'a named default export class keeps its own name',
    'export default class Failed extends Error {}',
    1,
    16,
    'Failed',
    'Error',
  ),
  reportedClass(
    'a class expression passed as an argument gets the name UnnamedError',
    'register(class extends RangeError {});',
    1,
    10,
    'UnnamedError',
    'RangeError',
  ),
  reportedClass(
    'a class declared inside a function is reported',
    lines('export function make() {', '  class Local extends Error {}', '  return Local;', '}'),
    2,
    3,
    'Local',
    'Error',
  ),
  reportedClasses(
    'two classes in one file give two reports in source order',
    lines('class A extends Error {}', 'class B extends TypeError {}'),
    [
      { line: 1, column: 1, name: 'A', base: 'Error' },
      { line: 2, column: 1, name: 'B', base: 'TypeError' },
    ],
  ),
  reportedClass(
    'a type alias named Error does not hide the global base of a class',
    lines('type Error = { code: string };', FAILED_CLASS('Error')),
    2,
    8,
    'Failed',
    'Error',
  ),
  {
    ...reportedClass(
      'a folder that only starts with packages/kernel is not exempt',
      FAILED_CLASS('Error'),
      1,
      8,
      'Failed',
      'Error',
      'packages/kernel-tools/src/x.ts',
    ),
    options: KERNEL_OPTIONS,
  },
  {
    ...reported(
      '[regression] the kernel exemption does not cover `new Error`',
      "export const failure = new Error('x');",
      1,
      24,
      KERNEL_SCOPE_FILE,
    ),
    options: KERNEL_OPTIONS,
  },
  reportedClass(
    'without kernelDirs no folder is exempt, so the rule holds no path of a repository',
    FAILED_CLASS('Error'),
    1,
    8,
    'Failed',
    'Error',
    KERNEL_SCOPE_FILE,
  ),
];

const valid: readonly ValidCase[] = [
  accepted(
    '[regression] valid, a NamedError base with typed fields is not a platform error class',
    lines(
      "import { NamedError } from '@better-effect/core';",
      "export class NotFound extends NamedError('NotFound')<{ id: string }> {}",
    ),
  ),
  accepted(
    '[regression] valid, a class named Error declared in the file is a local base',
    lines('class Error {}', FAILED_CLASS('Error')),
  ),
  accepted(
    '[regression] valid, an imported Error is a local base',
    lines("import { Error } from './errors.ts';", FAILED_CLASS('Error')),
  ),
  accepted(
    '[regression] valid, a parameter named Error is a local base',
    lines('export function make(Error) {', '  return class extends Error {};', '}'),
  ),
  accepted(
    '[regression] valid, a local globalThis hides the platform holder',
    lines('const globalThis = { Error: class {} };', FAILED_CLASS('globalThis.Error')),
  ),
  accepted(
    '[regression] valid, a base built by a call is out of scope',
    lines(
      'declare const mixin: (base: typeof Error) => typeof Error;',
      'export class Failed extends mixin(Error) {}',
    ),
  ),
  accepted(
    '[regression] valid, a base outside the platform error set',
    lines(
      'export class Cache extends Map {}',
      'class Base {}',
      'export class Failed extends Base {}',
    ),
  ),
  accepted(
    '[regression] valid, a computed member base is out of scope',
    "export class Failed extends globalThis['Error'] {}",
  ),
  accepted(
    '[regression] valid, an interface that extends Error builds no class',
    'export interface Failed extends Error { code: string }',
  ),
  ...['src/user.spec.ts', 'src/user.test.ts', 'test/helpers.ts', 'src/__tests__/user.ts'].map(
    (filename) =>
      accepted(
        `[regression] valid, a class that extends Error is exempt in a test file (${filename})`,
        FAILED_CLASS('Error'),
        filename,
      ),
  ),
  {
    ...accepted(
      '[regression] valid, a class that extends Error is exempt in a kernelDirs folder',
      FAILED_CLASS('Error'),
      KERNEL_SCOPE_FILE,
    ),
    options: KERNEL_OPTIONS,
  },
  {
    ...accepted(
      '[regression] valid, a class that extends TypeError is exempt in a kernelDirs folder',
      FAILED_CLASS('TypeError'),
      KERNEL_SCOPE_FILE,
    ),
    options: KERNEL_OPTIONS,
  },
  {
    ...accepted(
      '[regression] valid, a class that extends Error is exempt in a nested kernelDirs folder',
      FAILED_CLASS('Error'),
      'packages/kernel/src/deep/nested.ts',
    ),
    options: KERNEL_OPTIONS,
  },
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
      'export function capture(target) {',
      '  Error.captureStackTrace(target);',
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
  it('[no-generic-error] the message for a reported class carries the class name and the base', () => {
    const messages = eslintMessages(
      { 'no-generic-error': noGenericErrorRule },
      FAILED_CLASS('TypeError'),
      SAMPLE_FILE,
    );
    expect(messages.map((message) => message.message)).toStrictEqual([
      "`class Failed extends TypeError` has no literal `name` and no typed fields, so callers cannot match it exhaustively. Fix: Replace `extends TypeError` with `extends NamedError('Failed')<{ ... }>` and put the class fields in the type argument. Import `NamedError` from `@better-effect/core`",
    ]);
  });

  it('[no-generic-error] the rule has the ids genericError and platformErrorSubclass and no others', () => {
    expect(Object.keys(noGenericErrorRule.meta?.messages ?? {}).toSorted()).toStrictEqual([
      'genericError',
      'platformErrorSubclass',
    ]);
  });

  it('[no-generic-error] the class report has no autofix and no suggestion', () => {
    const messages = eslintMessages(
      { 'no-generic-error': noGenericErrorRule },
      FAILED_CLASS('Error'),
      SAMPLE_FILE,
    );
    expect(messages).toHaveLength(1);
    expect(messages.map((message) => message.fix)).toStrictEqual([undefined]);
    expect(messages.map((message) => message.suggestions)).toStrictEqual([undefined]);
    expect(noGenericErrorRule.meta?.fixable).toBeUndefined();
    expect(noGenericErrorRule.meta?.hasSuggestions).toBeUndefined();
  });

  it('[no-generic-error] PLATFORM_ERROR_CLASSES holds exactly the ten platform error names', () => {
    expect([...PLATFORM_ERROR_CLASSES].toSorted()).toStrictEqual([
      'AggregateError',
      'DOMException',
      'Error',
      'EvalError',
      'RangeError',
      'ReferenceError',
      'SuppressedError',
      'SyntaxError',
      'TypeError',
      'URIError',
    ]);
  });

  it('[no-generic-error] [regression] `new` of a platform error class other than Error stays allowed', () => {
    expect(
      eslintMessages(
        { 'no-generic-error': noGenericErrorRule },
        lines(
          "export const kinds = [new TypeError('x'), new AggregateError([], 'x'), new DOMException('x')];",
        ),
        SAMPLE_FILE,
      ),
    ).toStrictEqual([]);
  });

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

  it('[no-generic-error] [regression] the options schema takes kernelDirs and rejects any other option', () => {
    expect(optionsError('no-generic-error', schemaProbe, [{ allow: ['Error'] }])).toMatch(
      /should NOT have additional properties/,
    );
    expect(optionsError('no-generic-error', schemaProbe, [{ kernelDirs: [''] }])).toMatch(
      /should NOT be shorter than 1 characters/,
    );
    expect(optionsError('no-generic-error', schemaProbe, [])).toBeUndefined();
    expect(optionsError('no-generic-error', schemaProbe, KERNEL_OPTIONS)).toBeUndefined();
  });

  it('[no-generic-error] the rule loads with no options', () => {
    expect(acceptsOptions('no-generic-error', noGenericErrorRule, [])).toBe(true);
  });

  it('[no-generic-error] is registered, at error in recommended, strict and migrate-from-effect, in both oxlint JSON presets, and not in the type-checked tiers', () => {
    expect(rules['no-generic-error']).toBe(noGenericErrorRule);
    expect(rowOf('no-generic-error')?.presets).toStrictEqual([
      'recommended',
      'strict',
      'migrate-from-effect',
    ]);
    for (const name of ['recommended', 'strict', 'migrate-from-effect'] as const)
      expect(presets[name]['@better-effect/no-generic-error'], name).toBe('error');
    const presetMap: Readonly<Record<string, PresetRules | undefined>> = presets;
    for (const name of ['recommended-type-checked', 'strict-type-checked']) {
      expect(Object.keys(presetMap[name] ?? {})).not.toContain('@better-effect/no-generic-error');
    }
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
