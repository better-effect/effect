import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';

const HEADER = "import { Effect, Schedule } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;

/** A case the rule reports as `fallbackSchedule` and leaves unchanged. */
const fallback = (name: string, code: string): InvalidCase => ({
  name: `[migrate-schedule] ${name}`,
  code: withHeader(code),
  errors: [report('fallbackSchedule')],
  output: null,
});

const invalid: InvalidCase[] = [
  {
    name: '[migrate-schedule] a count computed by an expression is copied',
    code: withHeader('Effect.retry(x, { times: fn() });'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: fn(), retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] a shorthand count is copied as a value',
    code: withHeader('Effect.retry(x, { times });'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: times, retryOnError: () => true });'),
  },
  fallback('a count written as a method', 'Effect.retry(x, { times() { return 2; } });'),
  fallback('a count method on repeat', 'Effect.repeat(x, { times() { return 2; } });'),
  fallback('a count written as a getter', 'Effect.retry(x, { get times() { return 2; } });'),
  fallback('a count written as a setter', 'Effect.retry(x, { set times(v) {} });'),
  fallback('a count written as an arrow value', 'Effect.retry(x, { times: () => 2 });'),
  fallback(
    'a count written as a function value',
    'Effect.retry(x, { times: function () { return 2; } });',
  ),
  fallback('a computed count key', "Effect.retry(x, { ['times']: 2 });"),
  fallback('a computed count method', "Effect.retry(x, { ['times']() { return 2; } });"),
  fallback(
    'a filter written as a method next to a bound',
    'Effect.retry(x, { times: 2, while(e) { return e.transient; } });',
  ),
  {
    name: '[migrate-schedule] a schedule method that returns a fixed schedule',
    code: withHeader('Effect.retry(x, { schedule() { return Schedule.fixed(10); } });'),
    errors: [report('fallbackSchedule'), report('fallbackSchedule')],
    output: null,
  },
];

runRuleCases(
  'migrate-schedule',
  migrateScheduleRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
