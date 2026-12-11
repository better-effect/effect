import { kernelBoundaryRule } from '../../src/rules/kernel-boundary.ts';
import { runRuleCases } from '../harness.ts';
import { reportAt } from '../support/cases.ts';

const SAMPLE_FILE = 'src/rejection.ts';
const PENDING = 'declare const pending: Promise<void>;';
const OPTIONAL_HANDLER = 'void pending.catch((globalThis as typeof globalThis)?.undefined);';

runRuleCases(
  'kernel-boundary',
  kernelBoundaryRule,
  {
    valid: [
      {
        name: '[kernel-boundary] [KB-1278-03] [regression] a wrapped optional read of global undefined is inert',
        filename: SAMPLE_FILE,
        code: [PENDING, OPTIONAL_HANDLER].join('\n'),
      },
    ],
    invalid: [
      {
        name: '[kernel-boundary] [KB-1278-01] [regression] a type assertion around catch preserves the report',
        filename: SAMPLE_FILE,
        code: [PENDING, 'void (pending.catch as typeof pending.catch)(() => {});'].join('\n'),
        errors: [reportAt('promiseCatch', 2, 15, { name: 'catch' })],
      },
      {
        name: '[kernel-boundary] [KB-1278-02] [regression] an instantiation around catch preserves the report',
        filename: SAMPLE_FILE,
        code: [PENDING, 'void (pending.catch<void>)(() => {});'].join('\n'),
        errors: [reportAt('promiseCatch', 2, 15, { name: 'catch' })],
      },
      {
        name: '[kernel-boundary] [KB-1278-04] [regression] a shadowed global with a callable undefined property is reported',
        filename: SAMPLE_FILE,
        code: [
          PENDING,
          'export function probe(globalThis: { undefined: () => void }): void {',
          `  ${OPTIONAL_HANDLER}`,
          '}',
        ].join('\n'),
        errors: [reportAt('promiseCatch', 3, 16, { name: 'catch' })],
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
