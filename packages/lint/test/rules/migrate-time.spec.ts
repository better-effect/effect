import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

const HEADER = "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-time] an already named op is left alone',
    code: withHeader("const nap = op('nap')(async ({ sleep }) => { await sleep(250); });"),
  },
  {
    name: '[migrate-time] inside a generator the generator rule owns Clock.currentTimeMillis',
    code: withHeader(
      'Effect.gen(function* () { const t = yield* Clock.currentTimeMillis; return t; });',
    ),
  },
  {
    name: '[migrate-time] already migrated',
    code: withHeader(lines('const D = 250;', 'const t = op()(async ({ now }) => now());')),
  },
  {
    name: '[migrate-time] a Duration helper from another library',
    code: lines("import { Duration } from 'luxon';", 'const d = Duration.fromMillis(250);'),
  },
  {
    name: '[migrate-time] a fake clock that is already a fakeClock call',
    code: withHeader(
      lines(
        "const clock = fakeClock({ now: NOW_MS, sleep: 'real' });",
        "const label = '5 seconds';",
      ),
    ),
  },
  {
    name: '[migrate-time] [T-1315] the derived clock rewrite is stable',
    code: withHeader("const clock = (nowMs: number) => fakeClock({ now: nowMs, sleep: 'real' });"),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-time] an op that is a property value is named by its key',
    code: withHeader("const api = { pause: Effect.sleep('1 second') };"),
    errors: [report('autoDuration')],
    output: withHeader(
      "const api = { pause: op('pause')(async ({ sleep }) => { await sleep(1_000); }) };",
    ),
  },
  {
    name: '[migrate-time] an op returned by a named arrow takes the arrow name',
    code: withHeader("const wait = () => Effect.sleep('1 second');"),
    errors: [report('autoDuration')],
    output: withHeader(
      "const wait = () => op('wait')(async ({ sleep }) => { await sleep(1_000); });",
    ),
  },
  {
    name: '[migrate-time] an op with no binding gets the fallback site name',
    filename: 'src/sample.ts',
    code: withHeader('run(Clock.currentTimeMillis);'),
    errors: [report('autoNow')],
    output: withHeader("run(op('sample_L2')(async ({ now }) => now()));"),
  },
  {
    name: '[migrate-time] a binding named like a context member gets a suffixed name',
    code: withHeader('const now = Clock.currentTimeMillis;'),
    errors: [report('autoNow')],
    output: withHeader("const now = op('nowOp')(async ({ now }) => now());"),
  },
  {
    name: '[migrate-time] a body that uses this stays an arrow and is named',
    code: withHeader('const nap = Effect.sleep(Duration.millis(this.delay));'),
    errors: [report('autoDuration')],
    output: withHeader("const nap = op('nap')(async ({ sleep }) => { await sleep(this.delay); });"),
  },
  {
    name: '[migrate-time] Duration constructors',
    code: withHeader(
      lines(
        'const D = Duration.millis(250);',
        'const S = Duration.seconds(n);',
        'const Z = Duration.zero;',
      ),
    ),
    errors: [report('autoDuration'), report('autoDuration'), report('autoDuration')],
    output: withHeader(lines('const D = 250;', 'const S = n * 1_000;', 'const Z = 0;')),
  },
  {
    name: '[migrate-time] minutes and literal folding',
    code: withHeader(
      lines(
        'const A = Duration.minutes(2);',
        'const B = Duration.minutes(m);',
        'const C = Duration.seconds(5);',
      ),
    ),
    errors: [report('autoDuration'), report('autoDuration'), report('autoDuration')],
    output: withHeader(lines('const A = 120_000;', 'const B = m * 60_000;', 'const C = 5_000;')),
  },
  {
    name: '[migrate-time] a complex argument expression is parenthesised',
    code: withHeader('const t = Duration.seconds(a + b);'),
    errors: [report('autoDuration')],
    output: withHeader('const t = (a + b) * 1_000;'),
  },
  {
    name: '[migrate-time] a config-driven millis call',
    code: withHeader('const limit = Duration.millis(request.timeoutMs);'),
    errors: [report('autoDuration')],
    output: withHeader('const limit = request.timeoutMs;'),
  },
  {
    name: '[migrate-time] string durations of the simple form',
    code: withHeader("const nap = Effect.sleep('250 millis');"),
    errors: [report('autoDuration')],
    output: withHeader("const nap = op('nap')(async ({ sleep }) => { await sleep(250); });"),
  },
  {
    name: '[migrate-time] singular and plural units',
    code: withHeader(
      lines(
        "const a = Effect.sleep('1 second');",
        "const b = Effect.sleep('2 minutes');",
        'const c = Effect.sleep(Duration.seconds(30));',
      ),
    ),
    errors: [report('autoDuration'), report('autoDuration'), report('autoDuration')],
    output: withHeader(
      lines(
        "const a = op('a')(async ({ sleep }) => { await sleep(1_000); });",
        "const b = op('b')(async ({ sleep }) => { await sleep(120_000); });",
        "const c = op('c')(async ({ sleep }) => { await sleep(30_000); });",
      ),
    ),
  },
  {
    name: '[migrate-time] Clock.currentTimeMillis outside a generator',
    filename: 'src/sample.ts',
    code: withHeader('Effect.map(Clock.currentTimeMillis, (t) => t - s);'),
    errors: [report('autoNow')],
    output: withHeader("Effect.map(op('sample_L2')(async ({ now }) => now()), (t) => t - s);"),
  },
  {
    name: '[migrate-time] nested toMillis is rewritten inner-first (pass 1)',
    code: withHeader('const ms = Duration.toMillis(Duration.seconds(2));'),
    errors: [report('autoDuration'), report('autoDuration')],
    output: withHeader('const ms = Duration.toMillis(2_000);'),
    followUp: true,
  },
  {
    name: '[migrate-time] nested toMillis is rewritten inner-first (pass 2)',
    code: withHeader('const ms = Duration.toMillis(2_000);'),
    errors: [report('autoDuration')],
    output: withHeader('const ms = 2_000;'),
  },
  {
    name: '[migrate-time] Duration type annotations become number',
    code: withHeader('function wait(d: Duration.Duration): Duration.Duration { return d; }'),
    errors: [report('autoDuration'), report('autoDuration')],
    output: withHeader('function wait(d: number): number { return d; }'),
  },
  {
    name: '[migrate-time] a module-level delay constant',
    code: withHeader('const RETRY_DELAY = Duration.millis(250);'),
    errors: [report('autoDuration')],
    output: withHeader('const RETRY_DELAY = 250;'),
  },
  {
    name: '[migrate-time] hours, days and weeks constructors and the infinite duration',
    code: withHeader(
      lines(
        'const H = Duration.hours(2);',
        'const D = Duration.days(d);',
        'const W = Duration.weeks(1);',
        'const NEVER = Duration.infinity;',
      ),
    ),
    errors: [
      report('autoDuration'),
      report('autoDuration'),
      report('autoDuration'),
      report('autoDuration'),
    ],
    output: withHeader(
      lines(
        'const H = 7_200_000;',
        'const D = d * 86_400_000;',
        'const W = 604_800_000;',
        'const NEVER = Infinity;',
      ),
    ),
  },
  {
    name: '[migrate-time] every unit and decimals of the duration grammar in literal strings',
    code: withHeader(
      lines(
        "const a = Effect.sleep('1.5 hours');",
        "const b = Effect.sleep('2 days');",
        "const c = Effect.sleep('1 week');",
        "const d = Effect.sleep('500 micros');",
        "const e = Effect.sleep('10seconds');",
      ),
    ),
    errors: [
      report('autoDuration'),
      report('autoDuration'),
      report('autoDuration'),
      report('autoDuration'),
      report('autoDuration'),
    ],
    output: withHeader(
      lines(
        "const a = op('a')(async ({ sleep }) => { await sleep(5_400_000); });",
        "const b = op('b')(async ({ sleep }) => { await sleep(172_800_000); });",
        "const c = op('c')(async ({ sleep }) => { await sleep(604_800_000); });",
        "const d = op('d')(async ({ sleep }) => { await sleep(0.5); });",
        "const e = op('e')(async ({ sleep }) => { await sleep(10_000); });",
      ),
    ),
  },
  {
    name: '[migrate-time] the word Infinity is a duration',
    code: withHeader("const forever = Effect.sleep('Infinity');"),
    errors: [report('autoDuration')],
    output: withHeader(
      "const forever = op('forever')(async ({ sleep }) => { await sleep(Infinity); });",
    ),
  },
  {
    name: '[migrate-time] a non-literal string duration goes through the generated parser',
    code: withHeader('const nap = Effect.sleep(`${n} seconds`);'),
    errors: [report('autoParseDuration')],
    output: withHeader(
      "const nap = op('nap')(async ({ sleep }) => { await sleep(parseDurationMs(`${n} seconds`)); });",
    ),
  },
  {
    name: '[migrate-time] a compound or unsupported duration literal goes through the generated parser',
    code: withHeader(
      lines(
        "const a = Effect.sleep('1 minute 30 seconds');",
        "const b = Effect.sleep('1 fortnight');",
      ),
    ),
    errors: [report('autoParseDuration'), report('autoParseDuration')],
    output: withHeader(
      lines(
        "const a = op('a')(async ({ sleep }) => { await sleep(parseDurationMs('1 minute 30 seconds')); });",
        "const b = op('b')(async ({ sleep }) => { await sleep(parseDurationMs('1 fortnight')); });",
      ),
    ),
  },
];

runRuleCases('migrate-time', migrateTimeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
