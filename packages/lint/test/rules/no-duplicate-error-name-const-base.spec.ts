import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { duplicateErrorNameRule } from '../../src/rules/no-duplicate-error-name.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORT = "import { NamedError } from '@better-effect/core';";
const SAME_BASE = "const SameBase = NamedError('Same');";
const FIRST_ON_BASE = 'export class First extends SameBase<{}> {}';
const SECOND_ON_BASE = 'export class Second extends SameBase<{}> {}';
const FIRST_INLINE = "export class First extends NamedError('Same')<{}> {}";
const SECOND_INLINE = "export class Second extends NamedError('Same')<{}> {}";
const FILE = 'src/sample.ts';

const valid: ValidCase[] = [
  {
    name: '[DCB-06] [regression] a let base is not read',
    code: lines(IMPORT, "let SameBase = NamedError('Same');", FIRST_ON_BASE, SECOND_INLINE),
    filename: FILE,
  },
  {
    name: '[DCB-07] [regression] a const base made by a function other than NamedError is not read',
    code: lines(
      IMPORT,
      'declare const makeBase: (tag: string) => new () => object;',
      "const SameBase = makeBase('Same');",
      'export class First extends SameBase {}',
      SECOND_INLINE,
    ),
    filename: FILE,
  },
  {
    name: '[DCB-08] [regression] a parameter that shadows the const is not read',
    code: lines(
      IMPORT,
      SAME_BASE,
      FIRST_ON_BASE,
      'export function make(SameBase: new () => object) {',
      '  class Second extends SameBase {}',
      '  return Second;',
      '}',
    ),
    filename: FILE,
  },
  {
    name: '[DCB-09] [regression] a const base whose tag is a variable is not compared',
    code: lines(
      IMPORT,
      "const tag = 'Same';",
      'const SameBase = NamedError(tag);',
      FIRST_ON_BASE,
      SECOND_INLINE,
    ),
    filename: FILE,
  },
  {
    name: '[DCB-10] [regression] a const base from a parameter that shadows the import is not read',
    code: lines(
      IMPORT,
      'export function make(NamedError: (tag: string) => new () => object) {',
      "  const LocalBase = NamedError('TypeError');",
      '  class Local extends LocalBase {}',
      '  return Local;',
      '}',
    ),
    filename: FILE,
  },
  {
    name: '[DCB-11] [regression] a const base from a local function that shadows the import is not read',
    code: lines(
      IMPORT,
      'export function make() {',
      '  function NamedError(tag: string) {',
      '    return class { readonly tag = tag; };',
      '  }',
      "  const LocalBase = NamedError('TypeError');",
      '  class Local extends LocalBase {}',
      '  return Local;',
      '}',
    ),
    filename: FILE,
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[DCB-01] an inline class with the tag of an earlier const base is reported on the tag',
    code: lines(IMPORT, SAME_BASE, FIRST_ON_BASE, SECOND_INLINE),
    filename: FILE,
    errors: [reportAt('duplicateTag', 4, 40, { tag: 'Same', other: 'src/sample.ts:3' })],
    output: null,
  },
  {
    name: '[DCB-02] a class on a const base with the tag of an earlier class is reported on the base name',
    code: lines(IMPORT, SAME_BASE, FIRST_INLINE, SECOND_ON_BASE),
    filename: FILE,
    errors: [reportAt('duplicateTag', 4, 29, { tag: 'Same', other: 'src/sample.ts:3' })],
    output: null,
  },
  {
    name: '[DCB-03] two classes on one frozen const base carry one tag',
    code: lines(
      IMPORT,
      "const SameBase = Object.freeze(NamedError('Same'));",
      FIRST_ON_BASE,
      SECOND_ON_BASE,
    ),
    filename: FILE,
    errors: [reportAt('duplicateTag', 4, 29, { tag: 'Same', other: 'src/sample.ts:3' })],
    output: null,
  },
  {
    name: '[DCB-04] a const base with a reserved tag is reported on the base name',
    code: lines(
      IMPORT,
      "const BadInputBase = NamedError('TypeError');",
      'export class BadInput extends BadInputBase<{}> {}',
    ),
    filename: FILE,
    errors: [reportAt('duplicateTag', 3, 31, { tag: 'TypeError', other: 'platform' })],
    output: null,
  },
  {
    name: '[DCB-05] a const base from a listed NamedError module is checked against all platform names',
    code: lines(
      "import { NamedError } from '@better-effect/kernel';",
      "const LostBase = NamedError('NotFoundError');",
      'export class Lost extends LostBase<{}> {}',
    ),
    filename: FILE,
    options: [{ platformNames: 'all', namedErrorModules: ['@better-effect/kernel'] }],
    errors: [reportAt('duplicateTag', 3, 27, { tag: 'NotFoundError', other: 'platform' })],
    output: null,
  },
  {
    name: '[DCB-12] a const base from a namespace import is reported on the base name',
    code: lines(
      "import * as core from '@better-effect/core';",
      "const LostBase = core.NamedError('TypeError');",
      'export class Lost extends LostBase<{}> {}',
    ),
    filename: FILE,
    errors: [reportAt('duplicateTag', 3, 27, { tag: 'TypeError', other: 'platform' })],
    output: null,
  },
];

runRuleCases(
  'no-duplicate-error-name (const base)',
  duplicateErrorNameRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
