/*
# Feature: migrate-time reports the clock factory entry (T-1333)

BDD: ai-plans/bdd/lint/migrate-services-clock-fixture.feature.md

the clock entry is reported once for the run (migrate-time)
  Scenario: a clock factory entry in an object
    Given `{ a: () => 1, clock: () => fixedClock(NOW_MS) }` with a same-file clock helper
    When migrate-time runs
    Then it reports `fallbackClock` at the entry and the text does not change

  Scenario: any other `clock` property is not reported (valid)
    Given `{ clock: () => other() }`, `{ clock: 5 }` and `{ clock: fixedClock(1) }` (a value, not a factory)
    Then nothing is reported

  Scenario: the report does not depend on the fixer pass (idempotent)
    Given the output of migrate-services
    Then running migrate-services again changes nothing

Unit tests are generated from this BDD description.
*/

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
