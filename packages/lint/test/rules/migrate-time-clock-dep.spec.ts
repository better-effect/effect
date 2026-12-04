import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

const HELPER = "const fixedClock = (n: number) => fakeClock({ now: n, sleep: 'real' });";

const valid: ValidCase[] = [
  {
    name: '[migrate-time] [T-1333] a clock property that is not a factory of a clock fixture is not reported',
    code: [
      HELPER,
      'export const a = { clock: () => other() };',
      'export const b = { clock: 5 };',
      'export const c = { clock: fixedClock(1) };',
    ].join('\n'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-time] [T-1333] a clock factory entry is reported once and left as it is',
    code: [HELPER, 'export const deps = { a: () => 1, clock: () => fixedClock(NOW_MS) };'].join(
      '\n',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
];

runRuleCases('migrate-time', migrateTimeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
