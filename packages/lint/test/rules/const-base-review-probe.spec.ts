import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { duplicateErrorNameRule } from '../../src/rules/no-duplicate-error-name.ts';
import { noInstanceofFailureRule } from '../../src/rules/no-instanceof-failure.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const IMPORT = "import { NamedError } from '@better-effect/core';";
const BASE = "const Base = NamedError('Gone');";
const CLASS = 'class Gone extends Base<{}> {}';
const FILE = 'src/sample.ts';

const instancesValid: ValidCase[] = [
  {
    name: 'local type-only Object does not hide a value shadowing global Object.freeze',
    code: lines(
      IMPORT,
      'const Object = { freeze: (_: unknown) => class Plain {} };',
      'export function check(e: unknown) {',
      '  type Object = string;',
      "  const LocalBase = Object.freeze(NamedError('TypeError'));",
      '  class Local extends LocalBase {}',
      '  return e instanceof Local;',
      '}',
    ),
    filename: FILE,
  },
];

const instancesInvalid: InvalidCase[] = [
  {
    name: 'type-only right operand shadow leaves the outer class visible',
    code: lines(
      IMPORT,
      BASE,
      CLASS,
      'export function check(e: unknown) {',
      '  type Gone = string;',
      '  return e instanceof Gone;',
      '}',
    ),
    filename: FILE,
    errors: [reportAt('instanceofFailure', 6, 10, { name: 'Gone' })],
    output: null,
  },
  {
    name: 'type-only base shadow leaves the const value visible',
    code: lines(
      IMPORT,
      BASE,
      'export function check(e: unknown) {',
      '  type Base = number;',
      '  class Local extends Base<{}> {}',
      '  return e instanceof Local;',
      '}',
    ),
    filename: FILE,
    errors: [reportAt('instanceofFailure', 6, 10, { name: 'Local' })],
    output: null,
  },
  {
    name: 'type-only left operand shadow keeps the safe fix',
    code: lines(
      IMPORT,
      BASE,
      CLASS,
      'export function check(e: Gone) {',
      '  {',
      '    type e = string;',
      '    return e instanceof Gone;',
      '  }',
      '}',
    ),
    filename: FILE,
    errors: [reportAt('instanceofFailure', 7, 12, { name: 'Gone' })],
    output: lines(
      IMPORT,
      BASE,
      CLASS,
      'export function check(e: Gone) {',
      '  {',
      '    type e = string;',
      "    return e.name === 'Gone';",
      '  }',
      '}',
    ),
  },
  {
    name: 'optional typed operand reports without an unsafe fix',
    code: lines(
      IMPORT,
      BASE,
      CLASS,
      'export function check(e?: Gone) { return e instanceof Gone; }',
    ),
    filename: FILE,
    errors: [reportAt('instanceofFailure', 4, 42, { name: 'Gone' })],
    output: null,
  },
];

runRuleCases(
  'no-instanceof-failure review probes',
  noInstanceofFailureRule,
  { valid: instancesValid, invalid: instancesInvalid },
  { hosts: ['eslint', 'oxlint'] },
);

const namesValid: ValidCase[] = instancesValid;
runRuleCases(
  'no-duplicate-error-name review probes',
  duplicateErrorNameRule,
  { valid: namesValid, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);
