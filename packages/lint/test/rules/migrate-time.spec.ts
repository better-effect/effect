import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const derivedClock = (...members: string[]): string =>
  lines(
    'const fixedClock = (nowMs: number) =>',
    '  Layer.effect(',
    '    Clock.Clock,',
    '    Effect.map(Clock.Clock, (real) => ({',
    ...members.map((member) => `      ${member},`),
    '    })),',
    '  );',
  );

const ROUTER_MEMBERS = [
  'currentTimeMillisUnsafe: () => nowMs',
  'currentTimeMillis: Effect.succeed(nowMs)',
  'currentTimeNanosUnsafe: () => BigInt(nowMs) * 1_000_000n',
  'currentTimeNanos: Effect.succeed(BigInt(nowMs) * 1_000_000n)',
  'monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe()',
  'monotonicTimeNanos: real.monotonicTimeNanos',
  'sleep: (duration) => real.sleep(duration)',
];

const FAKE_REAL = lines(
  'const fixedClock = (nowMs: number) =>',
  "  fakeClock({ now: nowMs, sleep: 'real' });",
);

const derivedFallback = (name: string, ...members: string[]): InvalidCase => {
  const code = withHeader(derivedClock(...members));
  return {
    name: `[migrate-time] [T-1315] a derived clock layer that is not a plain pin: ${name}`,
    code,
    errors: [reportAt('fallbackClock', 3, 3)],
    output: null,
  };
};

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
  {
    name: '[migrate-time] a fixed-wall-time clock layer with real sleep becomes fakeClock',
    code: withHeader(
      lines(
        'const NOW_MS = Date.UTC(2026, 0, 1);',
        'const fixedClock = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: Effect.succeed(NOW_MS) });',
      ),
    ),
    errors: [reportAt('autoFakeClock', 3, 20)],
    output: withHeader(
      lines(
        'const NOW_MS = Date.UTC(2026, 0, 1);',
        "const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });",
      ),
    ),
  },
  {
    name: '[migrate-time] the constant written as a thunk or as Effect.sync',
    code: withHeader(
      lines(
        'const a = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: () => T0 });',
        'const b = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: Effect.sync(() => T0) });',
      ),
    ),
    errors: [report('autoFakeClock'), report('autoFakeClock')],
    output: withHeader(
      lines(
        "const a = fakeClock({ now: T0, sleep: 'real' });",
        "const b = fakeClock({ now: T0, sleep: 'real' });",
      ),
    ),
  },
  {
    name: '[migrate-time] providing the clock to a migrated run becomes a run option',
    code: withHeader(
      lines(
        "const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });",
        'const r = await run(Effect.provide(program, fixedClock), {});',
      ),
    ),
    errors: [report('autoFakeClock')],
    output: withHeader(
      lines(
        "const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });",
        'const r = await run(program, {}, { clock: fixedClock });',
      ),
    ),
  },
  {
    name: '[migrate-time] an existing run options object gets the clock added',
    code: withHeader(
      lines(
        "const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });",
        'const r = await run(Effect.provide(program, fixedClock), {}, { signal });',
      ),
    ),
    errors: [report('autoFakeClock')],
    output: withHeader(
      lines(
        "const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });",
        'const r = await run(program, {}, { signal, clock: fixedClock });',
      ),
    ),
  },
  {
    name: "[migrate-time] TestClock members become awaited mover calls on the file's fake clock",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async ({ use }) => {',
        '  await use(TestClock.adjust(1000));',
        "  await use(TestClock.adjust('2 seconds'));",
        '  await use(TestClock.setTime(NOW_MS));',
        '});',
      ),
    ),
    errors: [report('autoClockMover'), report('autoClockMover'), report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async () => {',
        '  await clock.advance(1000);',
        '  await clock.advance(2_000);',
        '  await clock.set(NOW_MS);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-time] setTime with a constant Date becomes the epoch-millisecond number',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async ({ use }) => {',
        "  await use(TestClock.setTime(new Date('2024-01-01T00:00:00Z')));",
        '});',
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async () => {',
        '  await clock.set(1704067200000);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-time] setTime with a computed Date reads its epoch milliseconds',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async ({ use }) => {',
        '  await use(TestClock.setTime(new Date(start + 1000)));',
        '  await use(TestClock.setTime(new Date(0)));',
        '});',
      ),
    ),
    errors: [report('autoClockMover'), report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async () => {',
        '  await clock.set(new Date(start + 1000).getTime());',
        '  await clock.set(0);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-time] an unreadable date text keeps the Date so the run still fails the way Effect would',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async ({ use }) => {',
        "  await use(TestClock.setTime(new Date('nope')));",
        '});',
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async () => {',
        "  await clock.set(new Date('nope').getTime());",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-time] setTime with a number or a name is left as written',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async ({ use }) => {',
        '  await use(TestClock.setTime(NOW_MS + 5));',
        '});',
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async () => {',
        '  await clock.set(NOW_MS + 5);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-time] a clock implementation that is not a pinned constant',
    code: withHeader(
      'const skewed = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: Effect.sync(() => Date.now() + skew) });',
    ),
    errors: [reportAt('fallbackClock', 2, 16)],
    output: null,
  },
  {
    name: '[migrate-time] TestClock with no fake clock binding in the file',
    code: withHeader('await use(TestClock.adjust(1000));'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] TestClock with two fake clock bindings is ambiguous',
    code: withHeader(
      lines(
        'const a = fakeClock();',
        'const b = fakeClock();',
        'await use(TestClock.adjust(1000));',
      ),
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] the clock is provided to a runner that is not migrated yet',
    code: withHeader(
      lines(
        "const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });",
        'const v = await Effect.runPromise(Effect.provide(program, fixedClock));',
      ),
    ),
    errors: [report('pendingInner')],
    output: null,
  },
  {
    name: '[migrate-time] TestClock.layer() becomes a virtual fake clock',
    code: withHeader('const clock = TestClock.layer();'),
    errors: [reportAt('autoFakeClock', 2, 15)],
    output: withHeader("const clock = fakeClock({ sleep: 'virtual' });"),
  },
  {
    name: '[migrate-time] a TestClock.layer provided to a migrated run becomes the run clock',
    code: withHeader(
      lines(
        'const clock = TestClock.layer();',
        'const r = await run(Effect.provide(program, clock), {});',
      ),
    ),
    errors: [reportAt('autoFakeClock', 2, 15), report('autoFakeClock')],
    output: withHeader(
      lines(
        "const clock = fakeClock({ sleep: 'virtual' });",
        'const r = await run(program, {}, { clock });',
      ),
    ),
  },
  {
    name: '[migrate-time] TestClock imported from effect/testing is recognised',
    code: lines("import { TestClock } from 'effect/testing';", 'const clock = TestClock.layer();'),
    errors: [reportAt('autoFakeClock', 2, 15)],
    output: lines(
      "import { TestClock } from 'effect/testing';",
      "const clock = fakeClock({ sleep: 'virtual' });",
    ),
  },
  {
    name: '[migrate-time] a TestClock from effect/testing provided to a migrated run becomes the run clock',
    code: lines(
      "import { TestClock } from 'effect/testing';",
      'const clock = TestClock.layer();',
      'const r = await run(Effect.provide(program, clock), {});',
    ),
    errors: [reportAt('autoFakeClock', 2, 15), reportAt('autoFakeClock', 3, 21)],
    output: lines(
      "import { TestClock } from 'effect/testing';",
      "const clock = fakeClock({ sleep: 'virtual' });",
      'const r = await run(program, {}, { clock });',
    ),
  },
  {
    name: '[migrate-time] [T-1315] a derived clock layer that pins the wall time becomes fakeClock',
    code: withHeader(derivedClock(...ROUTER_MEMBERS)),
    errors: [reportAt('autoFakeClock', 3, 3)],
    output: withHeader(FAKE_REAL),
  },
  {
    name: '[migrate-time] [T-1315] the pinned time written as a migrated op or only as the unsafe thunk',
    code: withHeader(
      lines(
        "const a = (nowMs: number) => Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillisUnsafe: () => nowMs, currentTimeMillis: op('currentTimeMillis')(async () => nowMs), sleep: real.sleep })));",
        'const b = (nowMs: number) => Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillisUnsafe: () => nowMs, sleep: real.sleep })));',
      ),
    ),
    errors: [reportAt('autoFakeClock', 2, 30), reportAt('autoFakeClock', 3, 30)],
    output: withHeader(
      lines(
        "const a = (nowMs: number) => fakeClock({ now: nowMs, sleep: 'real' });",
        "const b = (nowMs: number) => fakeClock({ now: nowMs, sleep: 'real' });",
      ),
    ),
  },
  derivedFallback(
    'the time is read from Date.now()',
    'currentTimeMillisUnsafe: () => Date.now()',
    'sleep: real.sleep',
  ),
  derivedFallback(
    'the two pinned members differ',
    'currentTimeMillisUnsafe: () => nowMs',
    'currentTimeMillis: Effect.succeed(other)',
    'sleep: real.sleep',
  ),
  derivedFallback(
    'sleep does not delegate to the real clock',
    'currentTimeMillisUnsafe: () => nowMs',
    'sleep: () => Effect.void',
  ),
  derivedFallback(
    'a member is unknown',
    'currentTimeMillisUnsafe: () => nowMs',
    'sleep: real.sleep',
    'tick: real.sleep',
  ),
  derivedFallback('no member pins the time', 'sleep: real.sleep'),
  derivedFallback('the mapper returns a spread', '...real', 'currentTimeMillisUnsafe: () => nowMs'),
  {
    name: '[migrate-time] [T-1315] Effect.map over the clock outside a layer keeps its per-reference fallback',
    code: withHeader('const probe = Effect.map(Clock.Clock, (real) => real);'),
    errors: [reportAt('fallbackClock', 2, 26)],
    output: null,
  },
];

runRuleCases('migrate-time', migrateTimeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
