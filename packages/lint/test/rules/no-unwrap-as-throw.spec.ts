import { noUnwrapAsThrowRule } from '../../src/rules/no-unwrap-as-throw.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt, reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';

const SAMPLE_FILE = 'src/memo.ts';
const KERNEL_SPEC_FILE = 'packages/kernel/test/unwrap.spec.ts';
const PACKAGE_SPEC_FILE = 'packages/cache/test/memo.spec.ts';
const KERNEL = "import { err, unwrap } from '@better-effect/kernel';";
const KERNEL_PANIC = "import { err, unwrap, panic } from '@better-effect/kernel';";
const LITERAL = "import { unwrap } from '@better-effect/kernel';";
const LITERAL_PANIC = "import { unwrap, panic } from '@better-effect/kernel';";
const NAMESPACE = "import * as core from '@better-effect/core';";
const CLASS = 'class E extends Error {}';
const THROWN = 'declare const thrown: unknown;';
const DIRECT = "export const value = unwrap(err(new RangeError('x')));";
const FIXED = "export const value = panic(new RangeError('x'));";

function source(...lines: readonly string[]): string {
  return lines.join('\n');
}

function accepted(name: string, code: string, filename: string = SAMPLE_FILE): ValidCase {
  return { name, code, filename };
}

function fixed(name: string, code: string, output: string): InvalidCase {
  return { name, code, output, errors: [report('unwrapAsThrow')], filename: SAMPLE_FILE };
}

function reportedOnly(name: string, code: string): InvalidCase {
  return { name, code, output: null, errors: [report('unwrapAsThrow')], filename: SAMPLE_FILE };
}

function suggested(name: string, code: string, suggestion: string): InvalidCase {
  const expected: ExpectedReport = reportWithSuggestions('unwrapAsThrow', [
    { messageId: 'callPanic', output: suggestion },
  ]);
  return { name, code, output: null, errors: [expected], filename: SAMPLE_FILE };
}

const valid: readonly ValidCase[] = [
  accepted(
    '[NUAT-01] a panic call is accepted',
    source(
      "import { panic } from '@better-effect/kernel';",
      "export const value = panic(new RangeError('x'));",
    ),
  ),
  accepted(
    '[NUAT-02] unwrap of a named Result is accepted',
    source(
      KERNEL,
      "export const result = err(new RangeError('x'));",
      'export const value = unwrap(result);',
    ),
  ),
  accepted(
    '[NUAT-03] a literal of kind ok is accepted',
    source(LITERAL, "export const value = unwrap({ kind: 'ok', value: 1 });"),
  ),
  accepted(
    '[NUAT-04] unwrap and err of another module are accepted',
    source("import { err, unwrap } from 'other-result';", DIRECT),
  ),
  accepted(
    '[NUAT-05] a literal with a spread is accepted',
    source(
      LITERAL,
      'declare const rest: { readonly defect: unknown };',
      "export const value = unwrap({ kind: 'defect', ...rest });",
    ),
  ),
  accepted(
    '[NUAT-21] a local function named unwrap that shadows the import is accepted',
    source(
      KERNEL,
      'export function read(count: number): number {',
      '  function unwrap(input: unknown): number {',
      '    return input === undefined ? 0 : count;',
      '  }',
      "  return unwrap(err(new RangeError('x')));",
      '}',
    ),
  ),
  accepted(
    '[NUAT-22] unwrap and err imported by a relative path in a spec file are accepted',
    source(
      "import { err, unwrap } from '../src/result.ts';",
      'export const read = (value: unknown): never => unwrap(err(value));',
    ),
    KERNEL_SPEC_FILE,
  ),
  accepted(
    '[NUAT-25] unwrap of the kernel with err of another module is accepted',
    source(LITERAL, "import { err } from 'other-result';", DIRECT),
  ),
  accepted(
    '[NUAT-28] unwrap of another module with err of the kernel is accepted',
    source(
      "import { err } from '@better-effect/kernel';",
      "import { unwrap } from 'other-result';",
      DIRECT,
    ),
  ),
];

const invalid: readonly InvalidCase[] = [
  {
    name: '[NUAT-06] err of a new error becomes panic, and panic joins the import',
    code: source(KERNEL, DIRECT),
    output: source(KERNEL_PANIC, FIXED),
    errors: [reportAt('unwrapAsThrow', 2, 22)],
    filename: SAMPLE_FILE,
  },
  fixed(
    '[NUAT-07] a defect literal becomes panic of the defect',
    source(LITERAL, THROWN, "export const value = unwrap({ kind: 'defect', defect: thrown });"),
    source(LITERAL_PANIC, THROWN, 'export const value = panic(thrown);'),
  ),
  fixed(
    '[NUAT-08] an aborted literal with a shorthand reason becomes panic of the reason',
    source(
      LITERAL,
      "export const stop = (reason: unknown): never => unwrap({ kind: 'aborted', reason });",
    ),
    source(LITERAL_PANIC, 'export const stop = (reason: unknown): never => panic(reason);'),
  ),
  suggested(
    '[NUAT-09] err of a value gets a suggestion and no autofix',
    source(KERNEL, 'export const read = (value: unknown): never => unwrap(err(value));'),
    source(KERNEL_PANIC, 'export const read = (value: unknown): never => panic(value);'),
  ),
  fixed(
    '[NUAT-10] the calls through a namespace become the panic of that namespace',
    source(NAMESPACE, CLASS, 'export const value = core.unwrap(core.err(new E()));'),
    source(NAMESPACE, CLASS, 'export const value = core.panic(new E());'),
  ),
  reportedOnly(
    '[NUAT-11] a file that declares its own panic gets the report only',
    source(KERNEL, 'export const panic = (value: unknown): unknown => value;', DIRECT),
  ),
  reportedOnly(
    '[NUAT-12] a comment that the rewrite would drop gives the report only',
    source(KERNEL, "export const value = unwrap(err(/* keep */ new RangeError('x')));"),
  ),
  fixed(
    '[NUAT-13] a failure literal with a new error gets the autofix',
    source(LITERAL, CLASS, "export const value = unwrap({ kind: 'failure', error: new E() });"),
    source(LITERAL_PANIC, CLASS, 'export const value = panic(new E());'),
  ),
  suggested(
    '[NUAT-13] a failure literal with a value gets the suggestion',
    source(
      LITERAL,
      "export const read = (value: unknown): never => unwrap({ kind: 'failure', error: value });",
    ),
    source(LITERAL_PANIC, 'export const read = (value: unknown): never => panic(value);'),
  ),
  fixed(
    '[NUAT-14] a file that imports panic under another name gets that name, and its import stays',
    source("import { err, panic as fatal, unwrap } from '@better-effect/kernel';", DIRECT),
    source(
      "import { err, panic as fatal, unwrap } from '@better-effect/kernel';",
      "export const value = fatal(new RangeError('x'));",
    ),
  ),
  fixed(
    '[NUAT-15] unwrap and err under other names are reported',
    source(
      "import { err as failed, unwrap as open } from '@better-effect/kernel';",
      "export const value = open(failed(new RangeError('x')));",
    ),
    source("import { err as failed, unwrap as open, panic } from '@better-effect/kernel';", FIXED),
  ),
  reportedOnly(
    '[NUAT-16] a literal with another property gives the report only',
    source(
      LITERAL,
      THROWN,
      "export const value = unwrap({ kind: 'defect', defect: thrown, errors: [] });",
    ),
  ),
  reportedOnly(
    '[NUAT-17] err without an argument gives the report only',
    source(KERNEL, 'export const value = unwrap(err());'),
  ),
  reportedOnly(
    '[NUAT-17] err of a spread gives the report only',
    source(KERNEL, 'export const read = (items: [unknown]): never => unwrap(err(...items));'),
  ),
  reportedOnly(
    '[NUAT-17] a literal without its payload gives the report only',
    source(LITERAL, "export const value = unwrap({ kind: 'defect' });"),
  ),
  suggested(
    '[NUAT-18] a sequence expression keeps its parentheses in the suggestion',
    source(
      KERNEL,
      'export const read = (first: unknown, second: unknown): never => unwrap(err((first, second)));',
    ),
    source(
      KERNEL_PANIC,
      'export const read = (first: unknown, second: unknown): never => panic((first, second));',
    ),
  ),
  {
    name: '[NUAT-19] two calls in one file give two reports, and the first pass fixes one of them',
    code: source(
      KERNEL,
      "export const first = unwrap(err(new RangeError('a')));",
      "export const second = unwrap(err(new RangeError('b')));",
    ),
    output: source(
      KERNEL_PANIC,
      "export const first = panic(new RangeError('a'));",
      "export const second = unwrap(err(new RangeError('b')));",
    ),
    errors: [reportAt('unwrapAsThrow', 2, 22), reportAt('unwrapAsThrow', 3, 23)],
    followUp: true,
    filename: SAMPLE_FILE,
  },
  {
    name: '[NUAT-23] a spec file that imports from the kernel is reported like any other file',
    code: source(KERNEL, DIRECT),
    output: source(KERNEL_PANIC, FIXED),
    errors: [report('unwrapAsThrow')],
    filename: PACKAGE_SPEC_FILE,
  },
  fixed(
    '[NUAT-24] panic joins a named import of the core package',
    source("import { err, unwrap } from '@better-effect/core';", DIRECT),
    source("import { err, unwrap, panic } from '@better-effect/core';", FIXED),
  ),
  reportedOnly(
    '[NUAT-26] a file with no named import to extend gets the report only',
    source(NAMESPACE, 'const { err, unwrap } = core;', DIRECT),
  ),
  reportedOnly(
    '[NUAT-27] a computed member access gets the report only',
    source(NAMESPACE, CLASS, "export const value = core['unwrap'](core['err'](new E()));"),
  ),
  reportedOnly(
    '[NUAT-11] a parameter named panic around the call gives the report only',
    source(
      KERNEL,
      "export const read = (panic: unknown): never => unwrap(err(new RangeError('x')));",
    ),
  ),
];

runRuleCases(
  'no-unwrap-as-throw',
  noUnwrapAsThrowRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
