import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

const HEADER =
  "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nimport { fakeClock, op, run } from '@better-effect/core';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const p = Effect.provide(program, other);',
    code: withHeader(
      lines('const clock = fakeClock({ now: 0 });', 'const p = Effect.provide(program, other);'),
    ),
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const clock2 = fakeClock({ now: 1 }); / const main = run(Effect.provide(program, clock));',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const clock2 = fakeClock({ now: 1 });',
        'const main = run(Effect.provide(program, clock));',
      ),
    ),
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const t = Effect.gen(function* () { yield* TestClock.adjust(10); });',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const t = Effect.gen(function* () { yield* TestClock.adjust(10); });',
      ),
    ),
  },
  {
    name: '[migrate-time] const x = Clock.sleep;',
    code: withHeader('const x = Clock.sleep;'),
  },
  {
    name: '[migrate-time] const x = Duration.toMillis(a, b);',
    code: withHeader('const x = Duration.toMillis(a, b);'),
  },
  {
    name: "[migrate-time] const x = Duration.decode('1 second');",
    code: withHeader("const x = Duration.decode('1 second');"),
  },
  {
    name: '[migrate-time] const x = Effect.sleep();',
    code: withHeader('const x = Effect.sleep();'),
  },
  {
    name: '[migrate-time] const x = Effect.sleep(1, 2);',
    code: withHeader('const x = Effect.sleep(1, 2);'),
  },
  {
    name: '[migrate-time] const g = Effect.gen(function* () { const t = yield* Clock.currentTimeMillis; });',
    code: withHeader(
      'const g = Effect.gen(function* () { const t = yield* Clock.currentTimeMillis; });',
    ),
  },
  {
    name: '[migrate-time] function f() { const deps = { clock() { return fakeClock({ now: 0 }); } }; return makeRuntime(layer); }',
    code: withHeader(
      'function f() { const deps = { clock() { return fakeClock({ now: 0 }); } }; return makeRuntime(layer); }',
    ),
    options: [{ runtimeFactoryImports: ['makeRuntime'] }],
  },
  {
    name: '[migrate-time] function f() { const deps = { clock: (x) => fakeClock({ now: 0 }) }; return makeRuntime(layer); }',
    code: withHeader(
      'function f() { const deps = { clock: (x) => fakeClock({ now: 0 }) }; return makeRuntime(layer); }',
    ),
    options: [{ runtimeFactoryImports: ['makeRuntime'] }],
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { ...base, currentTimeMillis: () => 5 });',
    code: withHeader(
      'const c = Layer.succeed(Clock.Clock, { ...base, currentTimeMillis: () => 5 });',
    ),
    errors: [report('autoFakeClock')],
    output: withHeader("const c = fakeClock({ now: 5, sleep: 'real' });"),
  },
  {
    name: "[migrate-time] const c = Layer.succeed(Clock.Clock, { ['currentTimeMillis']: () => 5 });",
    code: withHeader("const c = Layer.succeed(Clock.Clock, { ['currentTimeMillis']: () => 5 });"),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => 5, currentTimeMillis: () => 6 });',
    code: withHeader(
      'const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => 5, currentTimeMillis: () => 6 });',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => Date.UTC(2020, 1, 1) });',
    code: withHeader(
      'const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => Date.UTC(2020, 1, 1) });',
    ),
    errors: [report('autoFakeClock')],
    output: withHeader("const c = fakeClock({ now: Date.UTC(2020, 1, 1), sleep: 'real' });"),
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => Date.UTC(year, 1) });',
    code: withHeader(
      'const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => Date.UTC(year, 1) });',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => -5 });',
    code: withHeader('const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => -5 });'),
    errors: [report('autoFakeClock')],
    output: withHeader("const c = fakeClock({ now: -5, sleep: 'real' });"),
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => +5 });',
    code: withHeader('const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => +5 });'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => cfg.start });',
    code: withHeader(
      'const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => cfg.start });',
    ),
    errors: [report('autoFakeClock')],
    output: withHeader("const c = fakeClock({ now: cfg.start, sleep: 'real' });"),
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => cfg[start] });',
    code: withHeader(
      'const c = Layer.succeed(Clock.Clock, { currentTimeMillis: () => cfg[start] });',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: Effect.succeed(7) });',
    code: withHeader(
      'const c = Layer.succeed(Clock.Clock, { currentTimeMillis: Effect.succeed(7) });',
    ),
    errors: [report('autoFakeClock')],
    output: withHeader("const c = fakeClock({ now: 7, sleep: 'real' });"),
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: Effect.sync(() => 7) });',
    code: withHeader(
      'const c = Layer.succeed(Clock.Clock, { currentTimeMillis: Effect.sync(() => 7) });',
    ),
    errors: [report('autoFakeClock')],
    output: withHeader("const c = fakeClock({ now: 7, sleep: 'real' });"),
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: Effect.sync(() => { return 7; }) });',
    code: withHeader(
      'const c = Layer.succeed(Clock.Clock, { currentTimeMillis: Effect.sync(() => { return 7; }) });',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: Effect.promise(() => 7) });',
    code: withHeader(
      'const c = Layer.succeed(Clock.Clock, { currentTimeMillis: Effect.promise(() => 7) });',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: "[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t')(async () => 7) });",
    code: withHeader(
      "const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t')(async () => 7) });",
    ),
    errors: [report('autoFakeClock')],
    output: withHeader("const c = fakeClock({ now: 7, sleep: 'real' });"),
  },
  {
    name: "[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t')(async () => { return 7; }) });",
    code: withHeader(
      "const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t')(async () => { return 7; }) });",
    ),
    errors: [report('autoFakeClock')],
    output: withHeader("const c = fakeClock({ now: 7, sleep: 'real' });"),
  },
  {
    name: "[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t')(async function () { return 7; }) });",
    code: withHeader(
      "const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t')(async function () { return 7; }) });",
    ),
    errors: [report('autoFakeClock')],
    output: withHeader("const c = fakeClock({ now: 7, sleep: 'real' });"),
  },
  {
    name: "[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t', x)(async () => 7) });",
    code: withHeader(
      "const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t', x)(async () => 7) });",
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: "[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t')(async (ctx) => 7) });",
    code: withHeader(
      "const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t')(async (ctx) => 7) });",
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: "[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t')(async () => { log(); return 7; }) });",
    code: withHeader(
      "const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t')(async () => { log(); return 7; }) });",
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: "[migrate-time] const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t')(async () => now()) });",
    code: withHeader(
      "const c = Layer.succeed(Clock.Clock, { currentTimeMillis: op('t')(async () => now()) });",
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, impl);',
    code: withHeader('const c = Layer.succeed(Clock.Clock, impl);'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, {});',
    code: withHeader('const c = Layer.succeed(Clock.Clock, {});'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.succeed(Clock.Clock, { sleep: () => 1 });',
    code: withHeader('const c = Layer.succeed(Clock.Clock, { sleep: () => 1 });'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, currentTimeMillisUnsafe: () => 5, currentTimeNanos: x, sleep: real.sleep, monotonicTimeNanos: () => real.monotonicTimeNanos() })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, currentTimeMillisUnsafe: () => 5, currentTimeNanos: x, sleep: real.sleep, monotonicTimeNanos: () => real.monotonicTimeNanos() })));',
    ),
    errors: [report('autoFakeClock')],
    output: withHeader("const c = fakeClock({ now: 5, sleep: 'real' });"),
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, currentTimeMillisUnsafe: () => 6 })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, currentTimeMillisUnsafe: () => 6 })));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ sleep: real.sleep })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ sleep: real.sleep })));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, sleep: other.sleep })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, sleep: other.sleep })));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, sleep: () => other.sleep() })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, sleep: () => other.sleep() })));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, sleep: () => real.sleep() })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, sleep: () => real.sleep() })));',
    ),
    errors: [report('autoFakeClock')],
    output: withHeader("const c = fakeClock({ now: 5, sleep: 'real' });"),
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, sleep: () => { real.sleep(); } })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, sleep: () => { real.sleep(); } })));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
];

runRuleCases('migrate-time', migrateTimeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
