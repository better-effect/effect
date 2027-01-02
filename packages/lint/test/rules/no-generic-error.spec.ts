import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { noGenericErrorRule } from '../../src/rules/no-generic-error.ts';
import {
  lines,
  SAMPLE_FILE,
  OP,
  PLAIN_THROW,
  OP_BODY_THROW,
  DEC,
  FAILED_CLASS,
  KERNEL_SCOPE_FILE,
  KERNEL_OPTIONS,
} from '../support/generic-error-sources.ts';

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

runRuleCases(
  'no-generic-error',
  noGenericErrorRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
