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
