/*
# Feature: migrate-time never turns an unreadable time shape into broken code (T-1375)

BDD: ai-plans/bdd/lint/migrate-time-wrong-rewrites.feature.md

```gherkin
Feature: migrate-time never turns an unreadable time shape into broken code
  As a developer running the codemod
  I want a shape the rule cannot read to stay as written with a report
  So that I fix it by hand instead of debugging code the codemod broke

  Background:
    Given a file that imports `Clock`, `Duration`, `Effect`, `Layer` and `TestClock` from 'effect'

  # invalid: the duration constructor
  Scenario: a unit constructor with a spread argument is a fallback
    Given `const t = Duration.seconds(...a);`
    When the rule runs with --fix
    Then it reports `fallbackDuration` at the call
    And the text does not change

  Scenario: a millis constructor with a spread argument is a fallback
    Given `const t = Duration.millis(...a);`
    When the rule runs with --fix
    Then it reports `fallbackDuration` and the text does not change

  Scenario: a unit constructor with no argument or with extra arguments is a fallback
    Given `Duration.minutes()` and `Duration.seconds(1, 2)`
    When the rule runs with --fix
    Then each call reports `fallbackDuration` and the text does not change

  Scenario: a sleep of a spread duration keeps both calls
    Given `const nap = Effect.sleep(Duration.seconds(...a));`
    When the rule runs with --fix
    Then it reports `fallbackClock` at the sleep and `fallbackDuration` at the constructor
    And the text does not change

  # invalid: the argument of a mover is not a duration
  Scenario: a mover of a function reference is a fallback
    Given a file with one `fakeClock(...)` binding and `await use(TestClock.adjust(Duration.toMillis))` in an op body
    When the rule runs with --fix
    Then it reports `fallbackClock` at the adjust call and the text does not change

  Scenario: a sleep of a function reference is a fallback
    Given `const nap = Effect.sleep(Duration.toMillis);`
    When the rule runs with --fix
    Then it reports `fallbackClock` and the text does not change

  Scenario: a mover of an effect is a fallback, while the inner sleep is still rewritten on its own
    Given a file with one `fakeClock(...)` binding and `await use(TestClock.adjust(Effect.sleep(10)))` in an op body
    When the rule runs with --fix
    Then it reports `fallbackClock` at the adjust call
    And only the inner sleep becomes an op; the adjust call and its `use` stay

  Scenario: a mover of a migrated op stays a fallback on the next pass (exceptional, pass order)
    Given the output of the scenario above, `await use(TestClock.adjust(op(...)(async ({ sleep }) => { await sleep(10); })))`
    When the rule runs with --fix again
    Then it reports `fallbackClock` and the text does not change

  # invalid: a clock entry that is not known to be a clock
  Scenario: a clock entry whose body is not a known clock is not moved to the runtime factory
    Given `runtimeFactoryImports: ['makeRuntime']` and `function f() { const deps = { clock: () => other() }; return makeRuntime(layer); }`
    When the rule runs with --fix
    Then it reports `fallbackClock` at the entry
    And neither the entry nor the factory call changes

  Scenario: an unknown clock entry next to a factory call that already has options is reported, not removed
    Given `function f() { const deps = { clock: () => other(), a: 1 }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }`
    When the rule runs with --fix
    Then it reports `fallbackClock` at the entry and the text does not change

  # valid: what keeps working
  Scenario: a constructor with one plain argument is still rewritten
    Given `const t = Duration.seconds(a);`
    When the rule runs with --fix
    Then it becomes `const t = a * 1_000;`

  Scenario: a mover of a toMillis call still waits for the inner rewrite and then moves the clock
    Given a file with one `fakeClock(...)` binding and `await use(TestClock.adjust(Duration.toMillis(d)))` in an op body
    When the rule runs with --fix twice
    Then the result is `await clock.advance(d)` in an op body without `use`

  Scenario: a fixture clock entry still moves to the runtime factory (T-1360 unchanged)
    Given `function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(layer); }`
    When the rule runs with --fix
    Then the factory call becomes `makeRuntime(layer, { clock: fakeClock({ now: 0 }) })`

  Scenario: an unknown clock entry without a runtime factory call stays silent (T-1333 unchanged)
    Given `function f() { const deps = { clock: () => other() }; return deps; }` with the factory option set
    Then nothing is reported
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

const HEADER = "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => withHeader(rows.join('\n'));
const FACTORY = [{ runtimeFactoryImports: ['makeRuntime'] }];

/** An op body that moves the file's one fake clock by `argument` through `use`. */
const adjustIn = (argument: string): string =>
  lines(
    'const clock = fakeClock({ now: NOW_MS });',
    'const t = op()(async ({ use }) => {',
    `  await use(TestClock.adjust(${argument}));`,
    '});',
  );

const SLEEP_OP = "op('sample_L4')(async ({ sleep }) => { await sleep(10); })";

const valid: ValidCase[] = [
  {
    name: '[migrate-time] [T-1375] an unknown clock entry without a runtime factory call stays silent',
    code: withHeader('function f() { const deps = { clock: () => other() }; return deps; }'),
    options: FACTORY,
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-time] [T-1375] a unit constructor with a spread argument is a fallback',
    code: withHeader('const t = Duration.seconds(...a);'),
    errors: [reportAt('fallbackDuration', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-time] [T-1375] a millis constructor with a spread argument is a fallback',
    code: withHeader('const t = Duration.millis(...a);'),
    errors: [reportAt('fallbackDuration', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-time] [T-1375] a unit constructor with no argument or with extra arguments is a fallback',
    code: lines('const a = Duration.minutes();', 'const b = Duration.seconds(1, 2);'),
    errors: [reportAt('fallbackDuration', 2, 11), reportAt('fallbackDuration', 3, 11)],
    output: null,
  },
  {
    name: '[migrate-time] [T-1375] a sleep of a spread duration keeps both calls',
    code: withHeader('const nap = Effect.sleep(Duration.seconds(...a));'),
    errors: [reportAt('fallbackClock', 2, 13), reportAt('fallbackDuration', 2, 26)],
    output: null,
  },
  {
    name: '[migrate-time] [T-1375] a mover of a function reference is a fallback',
    code: adjustIn('Duration.toMillis'),
    errors: [reportAt('fallbackClock', 4, 13)],
    output: null,
  },
  {
    name: '[migrate-time] [T-1375] a sleep of a function reference is a fallback',
    code: withHeader('const nap = Effect.sleep(Duration.toMillis);'),
    errors: [reportAt('fallbackClock', 2, 13)],
    output: null,
  },
  {
    name: '[migrate-time] [T-1375] a mover of an effect is a fallback, while the inner sleep is still rewritten on its own',
    // The adjust call stays a fallback on the next pass (the case below).
    followUp: true,
    filename: 'src/sample.ts',
    code: adjustIn('Effect.sleep(10)'),
    errors: [reportAt('fallbackClock', 4, 13), reportAt('autoDuration', 4, 30)],
    output: adjustIn(SLEEP_OP),
  },
  {
    name: '[migrate-time] [T-1375] a mover of a migrated op stays a fallback on the next pass',
    code: adjustIn(SLEEP_OP),
    errors: [reportAt('fallbackClock', 4, 13)],
    output: null,
  },
  {
    name: '[migrate-time] [T-1375] a clock entry whose body is not a known clock is not moved to the runtime factory',
    code: withHeader(
      'function f() { const deps = { clock: () => other() }; return makeRuntime(layer); }',
    ),
    options: FACTORY,
    errors: [reportAt('fallbackClock', 2, 31)],
    output: null,
  },
  {
    name: '[migrate-time] [T-1375] an unknown clock entry next to a factory call that already has options is reported, not removed',
    code: withHeader(
      'function f() { const deps = { clock: () => other(), a: 1 }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }',
    ),
    options: FACTORY,
    errors: [reportAt('fallbackClock', 2, 31)],
    output: null,
  },
  {
    name: '[migrate-time] [T-1375] a constructor with one plain argument is still rewritten',
    code: withHeader('const t = Duration.seconds(a);'),
    errors: [report('autoDuration')],
    output: withHeader('const t = a * 1_000;'),
  },
  {
    name: '[migrate-time] [T-1375] a mover of a toMillis call waits for the inner rewrite',
    followUp: true,
    code: adjustIn('Duration.toMillis(d)'),
    errors: [report('autoClockMover'), report('autoDuration')],
    output: adjustIn('d'),
  },
  {
    name: '[migrate-time] [T-1375] a mover of a toMillis call then moves the clock',
    code: adjustIn('d'),
    errors: [report('autoClockMover')],
    output: lines(
      'const clock = fakeClock({ now: NOW_MS });',
      'const t = op()(async () => {',
      '  await clock.advance(d);',
      '});',
    ),
  },
  {
    name: '[migrate-time] [T-1375] a fixture clock entry still moves to the runtime factory (T-1360 unchanged)',
    followUp: true,
    code: withHeader(
      'function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(layer); }',
    ),
    options: FACTORY,
    errors: [report('fallbackClock'), report('autoFakeClock')],
    output: withHeader(
      'function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }',
    ),
  },
];

runRuleCases('migrate-time', migrateTimeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
