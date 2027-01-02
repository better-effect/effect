import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { transientFlagRule } from '../../src/rules/transient-flag.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const CORE = "import { airlock, NamedError } from '@better-effect/core';";
const FROZEN_BASE = "const GoneBase = Object.freeze(NamedError('Gone'));";
const GONE = 'export class Gone extends GoneBase<{}> {}';
const LOCK = 'export const lock = airlock({ classify: () => new Gone() });';

const valid: ValidCase[] = [
  {
    name: '[TFC-03] [regression] a class on a frozen const base that declares transient is not reported',
    code: lines(
      CORE,
      FROZEN_BASE,
      'export class Gone extends GoneBase<{}> { readonly transient = false; }',
      LOCK,
    ),
  },
  {
    name: '[TFC-04] [regression] a frozen let base is not read',
    code: lines(CORE, "let GoneBase = Object.freeze(NamedError('Gone'));", GONE, LOCK),
  },
  {
    name: '[TFC-05] [regression] a const base frozen by a parameter named Object is not read',
    code: lines(
      CORE,
      'export function wrap(Object: { freeze: (value: unknown) => new () => Error }) {',
      "  const GoneBase = Object.freeze(NamedError('Gone'));",
      '  class Gone extends GoneBase {}',
      '  return airlock({ classify: () => new Gone() });',
      '}',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[TFC-01] a class without transient on a frozen const base is reported on its name',
    code: lines(CORE, FROZEN_BASE, GONE, LOCK),
    errors: [reportAt('transientUndeclared', 3, 14, { name: 'Gone' })],
    output: null,
  },
  {
    name: '[TFC-02] [regression] a class without transient on a plain const base is reported',
    code: lines(CORE, "const GoneBase = NamedError('Gone');", GONE, LOCK),
    errors: [reportAt('transientUndeclared', 3, 14, { name: 'Gone' })],
    output: null,
  },
  {
    name: '[TFC-06] a frozen const base from a renamed import is read',
    code: lines(
      "import { airlock, NamedError as Named } from '@better-effect/core';",
      "const GoneBase = Object.freeze(Named('Gone'));",
      GONE,
      LOCK,
    ),
    errors: [reportAt('transientUndeclared', 3, 14, { name: 'Gone' })],
    output: null,
  },
];

runRuleCases(
  'transient-flag (const base)',
  transientFlagRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
