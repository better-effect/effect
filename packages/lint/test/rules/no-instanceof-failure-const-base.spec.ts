import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { noInstanceofFailureRule } from '../../src/rules/no-instanceof-failure.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORT = "import { NamedError } from '@better-effect/core';";
const SAME_BASE = "const SameBase = NamedError('Same');";
const FIRST_ON_BASE = 'export class First extends SameBase<{}> {}';
const CHECK_FIRST = 'export const check = (e: unknown): boolean => e instanceof First;';
const GONE_BASE = "const GoneBase = NamedError('Gone');";
const GONE_ON_BASE = 'export class Gone extends GoneBase<{}> {}';
const OTHER_INLINE = "export class Other extends NamedError('Other')<{}> {}";
const QUOTE_BASE = 'const GoneBase = NamedError("Can\'t");';
const QUOTE_INLINE = 'export class Gone extends NamedError("Can\'t")<{}> {}';
const CHECK_GONE = 'export const isGone = (e: Gone): boolean => e instanceof Gone;';
const FIXED_QUOTE = "export const isGone = (e: Gone): boolean => e.name === 'Can\\'t';";
const FILE = 'src/sample.ts';

const valid: ValidCase[] = [
  {
    name: '[ICB-05] [regression] a let base is not read',
    code: lines(IMPORT, "let SameBase = NamedError('Same');", FIRST_ON_BASE, CHECK_FIRST),
    filename: FILE,
  },
  {
    name: '[ICB-06] [regression] a const base made by a function other than NamedError is not read',
    code: lines(
      IMPORT,
      'declare const makeBase: (tag: string) => new () => object;',
      "const SameBase = makeBase('Same');",
      'export class First extends SameBase {}',
      CHECK_FIRST,
    ),
    filename: FILE,
  },
  {
    name: '[ICB-07] [regression] a parameter that shadows the const is not read',
    code: lines(
      IMPORT,
      SAME_BASE,
      'export function make(SameBase: new () => object) {',
      '  class First extends SameBase {}',
      '  return (e: unknown): boolean => e instanceof First;',
      '}',
    ),
    filename: FILE,
  },
  {
    name: '[ICB-08] [regression] a const base from a parameter that shadows the import is not read',
    code: lines(
      IMPORT,
      'export function check(NamedError: (tag: string) => new () => object, value: unknown) {',
      "  const LocalBase = NamedError('TypeError');",
      '  class Local extends LocalBase {}',
      '  return value instanceof Local;',
      '}',
    ),
    filename: FILE,
  },
  {
    name: '[ICB-09] [regression] a const base from a local function that shadows the import is not read',
    code: lines(
      IMPORT,
      'export function check(value: unknown) {',
      '  function NamedError(tag: string) {',
      '    return class { readonly tag = tag; };',
      '  }',
      "  const LocalBase = NamedError('TypeError');",
      '  class Local extends LocalBase {}',
      '  return value instanceof Local;',
      '}',
    ),
    filename: FILE,
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[ICB-01] a class on a const base is reported, with no fix for an unknown operand',
    code: lines(IMPORT, SAME_BASE, FIRST_ON_BASE, CHECK_FIRST),
    filename: FILE,
    errors: [reportAt('instanceofFailure', 4, 47, { name: 'First' })],
    output: null,
  },
  {
    name: '[ICB-02] a typed operand and a const base that is read once are fixed with the tag',
    code: lines(
      IMPORT,
      GONE_BASE,
      GONE_ON_BASE,
      OTHER_INLINE,
      'export const isGone = (e: Gone | Other): boolean => e instanceof Gone;',
    ),
    filename: FILE,
    errors: [reportAt('instanceofFailure', 5, 53, { name: 'Gone' })],
    output: lines(
      IMPORT,
      GONE_BASE,
      GONE_ON_BASE,
      OTHER_INLINE,
      "export const isGone = (e: Gone | Other): boolean => e.name === 'Gone';",
    ),
  },
  {
    name: '[ICB-03] a const base that two classes share is reported without a fix',
    code: lines(
      IMPORT,
      SAME_BASE,
      FIRST_ON_BASE,
      'export class Second extends SameBase<{}> {}',
      'export const isFirst = (e: First | Second): boolean => e instanceof First;',
    ),
    filename: FILE,
    errors: [reportAt('instanceofFailure', 5, 56, { name: 'First' })],
    output: null,
  },
  {
    name: '[ICB-4437-1] [regression] a class on an exported const base is reported without a fix',
    code: lines(IMPORT, "export const GoneBase = NamedError('Gone');", GONE_ON_BASE, CHECK_GONE),
    filename: FILE,
    errors: [reportAt('instanceofFailure', 4, 45, { name: 'Gone' })],
    output: null,
  },
  {
    name: '[ICB-04] a subclass of a class on a const base is reported without a fix',
    code: lines(
      IMPORT,
      GONE_BASE,
      GONE_ON_BASE,
      'export class Specific extends Gone {}',
      'export const check = (e: Gone): boolean => e instanceof Specific;',
    ),
    filename: FILE,
    errors: [reportAt('instanceofFailure', 5, 44, { name: 'Specific' })],
    output: null,
  },
  {
    name: '[ICB-10] the fix escapes a quote in the tag of a const base',
    code: lines(IMPORT, QUOTE_BASE, GONE_ON_BASE, CHECK_GONE),
    filename: FILE,
    errors: [reportAt('instanceofFailure', 4, 45, { name: 'Gone' })],
    output: lines(IMPORT, QUOTE_BASE, GONE_ON_BASE, FIXED_QUOTE),
  },
  {
    name: '[ICB-11] the fix escapes a quote in the tag of an inline class',
    code: lines(IMPORT, QUOTE_INLINE, CHECK_GONE),
    filename: FILE,
    errors: [reportAt('instanceofFailure', 3, 45, { name: 'Gone' })],
    output: lines(IMPORT, QUOTE_INLINE, FIXED_QUOTE),
  },
];

runRuleCases(
  'no-instanceof-failure (const base)',
  noInstanceofFailureRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
