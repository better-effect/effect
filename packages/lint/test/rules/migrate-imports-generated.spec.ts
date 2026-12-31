import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';

const FILENAME = 'src/sample.ts';

const valid: ValidCase[] = [
  {
    name: '[RAT-29][regression] a free call of addFractions gets no import',
    code: 'export const total = addFractions(left, right);',
    filename: FILENAME,
  },
  {
    name: '[RAT-29-1][regression] RAT-29: a free type Fraction gets no import',
    code: 'export type Price = Fraction;',
    filename: FILENAME,
  },
  {
    name: '[RAT-29-2][regression] RAT-29: a free constructor Fraction gets no import',
    code: 'export const value = new Fraction(1, 2);',
    filename: FILENAME,
  },
  {
    name: '[RAT-29-3][regression] RAT-29: a method named addFractions gets no import',
    code: 'export const total = other.addFractions(left, right);',
    filename: FILENAME,
  },
  {
    name: '[RAT-29-4][regression] RAT-29: a parameter named addFractions gets no import',
    code: 'export function f(addFractions: Function) { return addFractions(a, b); }',
    filename: FILENAME,
  },
  {
    name: '[RAT-29-5][regression] RAT-29: an import of addFractions from another module stays',
    code: "import { addFractions } from 'other'; export const total = addFractions(left, right);",
    filename: FILENAME,
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[RAT-13][regression] a free flip is imported after the packages, as before',
    code: "export const a = op('a')(async () => 1);\nexport const b = flip(a);",
    filename: FILENAME,
    errors: [{ messageId: 'autoAddImport' }, { messageId: 'autoAddImport' }],
    output:
      "import { op } from '@better-effect/core';\nimport { flip } from './migrated/flip.ts';\nexport const a = op('a')(async () => 1);\nexport const b = flip(a);",
    followUp: true,
  },
];

runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
