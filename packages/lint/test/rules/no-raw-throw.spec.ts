import { describe, expect, it } from '@rstest/core';
import tseslint from 'typescript-eslint';
import type { Linter } from 'eslint';
import { kernelBoundaryRule } from '../../src/rules/kernel-boundary.ts';
import { noRawThrowRule } from '../../src/rules/no-raw-throw.ts';
import { noThrowInOpRule } from '../../src/rules/no-throw-in-op.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { eslintMessages } from '../support/options.ts';

const SAMPLE_FILE = 'src/memo.ts';
const KERNEL_FILE = 'packages/kernel/src/x.ts';
const OP = "import { op } from '@better-effect/core';";
const PANIC = "import { panic } from '@better-effect/core';";
const TYPESCRIPT: Linter.LanguageOptions = { parser: tseslint.parser };

function source(...lines: readonly string[]): string {
  return lines.join('\n');
}

function accepted(name: string, code: string, filename: string = SAMPLE_FILE): ValidCase {
  return { name, code, filename };
}

function reported(
  name: string,
  code: string,
  errors: readonly ExpectedReport[],
  filename: string = SAMPLE_FILE,
): InvalidCase {
  return { name, code, errors, filename };
}

const rawThrow = (line: number, column: number): ExpectedReport =>
  reportAt('rawThrow', line, column);

const IN_OP_THROW = source(
  OP,
  'export const read = op()(async () => {',
  "  throw new RangeError('x');",
  '});',
);

const namespaceThrow = (moduleName: string): string =>
  source(
    `import * as core from '${moduleName}';`,
    'export const read = core.op()(async () => {',
    "  throw new RangeError('x');",
    '});',
  );

const valid: readonly ValidCase[] = [
  accepted(
    '[NRT-01] a panic call with a named error is not a throw statement',
    source(
      PANIC,
      'export function check(times: number): number {',
      "  if (times < 0) return panic(new RangeError('times must be 0 or more'));",
      '  return times;',
      '}',
    ),
  ),
  accepted(
    '[NRT-02] a rethrow through panic keeps the thrown value and is accepted',
    source(PANIC, 'export const rethrow = (thrown: unknown): never => panic(thrown);'),
  ),
  accepted(
    '[NRT-03] the word throw in a string, a comment or a property key is not reported',
    source(
      "export const text = 'throw new Error()';",
      '// throw 1;',
      'export const keys = { throw: 1 };',
    ),
  ),
  accepted('[NRT-04] a throw in an op body is left to no-throw-in-op', IN_OP_THROW),
];

const invalid: readonly InvalidCase[] = [
  reported(
    '[NRT-05] a throw statement in a plain function is reported',
    source('export function read(): never {', "  throw new RangeError('x');", '}'),
    [rawThrow(2, 3)],
  ),
  reported(
    '[NRT-06] the kernel folder is not exempt',
    source('export function read(): never {', "  throw new TypeError('x');", '}'),
    [rawThrow(2, 3)],
    KERNEL_FILE,
  ),
  reported(
    '[NRT-07] a rethrow of an unknown value is reported',
    source('export function pass(thrown: unknown): never {', '  throw thrown;', '}'),
    [rawThrow(2, 3)],
  ),
  reported(
    '[NRT-08] a throw in a callback inside an op body is reported',
    source(
      OP,
      'export const read = op()(async () => {',
      '  return [1].map((item) => {',
      '    throw item;',
      '  });',
      '});',
    ),
    [rawThrow(4, 5)],
  ),
  reported(
    '[NRT-09] a test file is not exempt',
    source('export const read = (): never => {', "  throw new RangeError('x');", '};'),
    [rawThrow(2, 3)],
    'test/memo.spec.ts',
  ),
  reported(
    '[NRT-10] every throw of a module is reported, each at its own place',
    source(
      'export function a(): never {',
      '  throw 1;',
      '}',
      'export const b = (): never => {',
      "  throw 'text';",
      '};',
    ),
    [rawThrow(2, 3), rawThrow(5, 3)],
  ),
];

runRuleCases('no-raw-throw', noRawThrowRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-raw-throw with the other throw rules', () => {
  it('[NRT-11] a throw in an op body gets one message, from no-throw-in-op', () => {
    const messages = eslintMessages(
      {
        'kernel-boundary': kernelBoundaryRule,
        'no-raw-throw': noRawThrowRule,
        'no-throw-in-op': noThrowInOpRule,
      },
      IN_OP_THROW,
      SAMPLE_FILE,
      TYPESCRIPT,
    );

    expect(messages.map((message) => message.ruleId)).toStrictEqual(['h/no-throw-in-op']);
  });

  it('[NRT-12] a throw outside an op gets one message, from no-raw-throw', () => {
    const messages = eslintMessages(
      {
        'kernel-boundary': kernelBoundaryRule,
        'no-raw-throw': noRawThrowRule,
        'no-throw-in-op': noThrowInOpRule,
      },
      source('export function read(): never {', "  throw new RangeError('x');", '}'),
      SAMPLE_FILE,
      TYPESCRIPT,
    );

    expect(messages.map((message) => message.ruleId)).toStrictEqual(['h/no-raw-throw']);
  });

  it('[NRT-13] [regression] a throw in a core.op body gets one message, from no-throw-in-op', () => {
    const messages = eslintMessages(
      { 'no-raw-throw': noRawThrowRule, 'no-throw-in-op': noThrowInOpRule },
      namespaceThrow('@better-effect/core'),
      SAMPLE_FILE,
      TYPESCRIPT,
    );

    expect(messages.map((message) => message.messageId)).toStrictEqual(['throwInOp']);
  });

  it('[NRT-14] [regression] a throw in a foreign core.op body gets one message, from no-raw-throw', () => {
    const messages = eslintMessages(
      { 'no-raw-throw': noRawThrowRule, 'no-throw-in-op': noThrowInOpRule },
      namespaceThrow('./other'),
      SAMPLE_FILE,
      TYPESCRIPT,
    );

    expect(messages.map((message) => message.messageId)).toStrictEqual(['rawThrow']);
  });
});
