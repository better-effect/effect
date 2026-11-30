/*
# Feature: migrate-time characterization (packages/lint, src/rules/migrate-time.ts, src/rules/migrate-time/*.ts)

Task T-1253 (REFACTOR, complexity <= 10 and max-depth 3). These scenarios pin what the rule does today for the clock
layer, derived clock, run option, mover, duration and sleep shapes that the main spec covers thinly, so the refactor
cannot change them. Expectations were recorded from the rule before the refactor; no behaviour is new. Each case name
is the scenario input.

```gherkin
Feature: migrate-time keeps its reports and rewrites through the refactor

  Background:
    Given a file that imports `Clock`, `Duration`, `Effect`, `Layer` and `TestClock` from 'effect'
    And `fakeClock`, `op` and `run` from '@better-effect/core'

  # valid
  Scenario: shapes the rule owns elsewhere or does not know stay silent
    Given a `Clock` member without a mapping, an `Effect.sleep` with a missing or extra argument, a deadline-free
      `Effect.provide` of another layer, or a `clock` entry while no runtime factory call takes options
    When the rule runs with --fix
    Then it reports nothing

  # valid
  Scenario: pinned clocks become fake clocks exactly as before
    Given `Layer.succeed(Clock.Clock, { currentTimeMillis })` or a derived `Layer.effect(Clock.Clock, Effect.map(...))`
      whose time is a constant thunk, `Effect.succeed`, `Effect.sync` or a migrated op, or `TestClock.layer()`
    When the rule runs with --fix
    Then it reports `autoFakeClock` and writes the same `fakeClock({ ... })` text as before

  # valid
  Scenario: run options, movers, durations and sleeps are rewritten exactly as before
    Given `run(Effect.provide(program, clock), ...)` with zero to three arguments, `use(TestClock.adjust|setTime(...))`
      in ops with plain, typed, rest or extra context parameters, `Duration` constructors and `Effect.sleep` text
    When the rule runs with --fix
    Then it reports the same message ids and writes the same text as before

  # invalid
  Scenario: unsupported clocks are manual items
    Given a clock implementation with a computed or duplicate key, an unknown or non-delegating member, a non-constant
      time, two different pinned times, a mapper that is not one plain parameter, or `TestClock.layer(5)`
    When the rule runs with --fix
    Then it reports `fallbackClock` and changes nothing

  # exceptional
  Scenario: a fake clock provided outside a migrated run waits or falls back
    Given `Effect.provide(program, clock)` under a not yet migrated runner, under another call, as a later argument,
      with a run option `clock` already set, or with two fake clocks in the file
    When the rule runs with --fix
    Then it reports `pendingInner` or `fallbackClock` (or nothing for two clocks) and changes nothing
```

Unit tests are generated from this BDD description.
*/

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
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, extra: 1 })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => 5, extra: 1 })));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ ...real, currentTimeMillis: () => 5 })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ ...real, currentTimeMillis: () => 5 })));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ [k]: () => 5 })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ [k]: () => 5 })));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => now() })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillis: () => now() })));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, ({ sleep }) => ({ currentTimeMillis: () => 5 })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, ({ sleep }) => ({ currentTimeMillis: () => 5 })));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (a, b) => ({ currentTimeMillis: () => 5 })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (a, b) => ({ currentTimeMillis: () => 5 })));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => build(real)));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => build(real)));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, function (real) { return {}; }));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Clock.Clock, function (real) { return {}; }));',
    ),
    errors: [report('fallbackClock'), report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, Effect.map(Other, (real) => ({ currentTimeMillis: () => 5 })));',
    code: withHeader(
      'const c = Layer.effect(Clock.Clock, Effect.map(Other, (real) => ({ currentTimeMillis: () => 5 })));',
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const c = Layer.effect(Clock.Clock, make());',
    code: withHeader('const c = Layer.effect(Clock.Clock, make());'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const t = TestClock.layer();',
    code: withHeader('const t = TestClock.layer();'),
    errors: [report('autoFakeClock')],
    output: withHeader("const t = fakeClock({ sleep: 'virtual' });"),
  },
  {
    name: '[migrate-time] const t = TestClock.layer(5);',
    code: withHeader('const t = TestClock.layer(5);'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const main = run(Effect.provide(program, clock));',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const main = run(Effect.provide(program, clock));',
      ),
    ),
    errors: [report('autoFakeClock')],
    output: withHeader(
      lines('const clock = fakeClock({ now: 0 });', 'const main = run(program, {}, { clock });'),
    ),
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const main = run(Effect.provide(program, clock), deps);',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const main = run(Effect.provide(program, clock), deps);',
      ),
    ),
    errors: [report('autoFakeClock')],
    output: withHeader(
      lines('const clock = fakeClock({ now: 0 });', 'const main = run(program, deps, { clock });'),
    ),
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const main = run(Effect.provide(program, clock), deps, opts);',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const main = run(Effect.provide(program, clock), deps, opts);',
      ),
    ),
    errors: [report('autoFakeClock')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const main = run(program, deps, { ...opts, clock });',
      ),
    ),
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const main = run(Effect.provide(program, clock), deps, {});',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const main = run(Effect.provide(program, clock), deps, {});',
      ),
    ),
    errors: [report('autoFakeClock')],
    output: withHeader(
      lines('const clock = fakeClock({ now: 0 });', 'const main = run(program, deps, { clock });'),
    ),
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const main = run(Effect.provide(program, clock), deps, { signal });',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const main = run(Effect.provide(program, clock), deps, { signal });',
      ),
    ),
    errors: [report('autoFakeClock')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const main = run(program, deps, { signal, clock });',
      ),
    ),
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const main = run(Effect.provide(program, clock), deps, { clock: other });',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const main = run(Effect.provide(program, clock), deps, { clock: other });',
      ),
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const fc = fakeClock({ now: 0 }); / const main = run(Effect.provide(program, fc));',
    code: withHeader(
      lines('const fc = fakeClock({ now: 0 });', 'const main = run(Effect.provide(program, fc));'),
    ),
    errors: [report('autoFakeClock')],
    output: withHeader(
      lines('const fc = fakeClock({ now: 0 });', 'const main = run(program, {}, { clock: fc });'),
    ),
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const main = Effect.runPromise(Effect.provide(program, clock));',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const main = Effect.runPromise(Effect.provide(program, clock));',
      ),
    ),
    errors: [report('pendingInner')],
    output: null,
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const main = other(Effect.provide(program, clock));',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const main = other(Effect.provide(program, clock));',
      ),
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const main = run(x, Effect.provide(program, clock));',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        'const main = run(x, Effect.provide(program, clock));',
      ),
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / const p = Effect.provide(program, clock);',
    code: withHeader(
      lines('const clock = fakeClock({ now: 0 });', 'const p = Effect.provide(program, clock);'),
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const clock = TestClock.layer(); / const main = run(Effect.provide(program, clock));',
    code: withHeader(
      lines(
        'const clock = TestClock.layer();',
        'const main = run(Effect.provide(program, clock));',
      ),
    ),
    errors: [report('autoFakeClock'), report('autoFakeClock')],
    output: withHeader(
      lines(
        "const clock = fakeClock({ sleep: 'virtual' });",
        'const main = run(program, {}, { clock });',
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }) => { await use(TestClock.adjust('1 second')); });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await use(TestClock.adjust('1 second')); });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async () => { await clock.advance(1_000); });",
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use, now }) => { await use(TestClock.adjust(Duration.seconds(2))); await use(TestClock.setTime(new Date('2020-01-01'))); });",
    // The fix leaves work for a later pass of the same rule.
    followUp: true,
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use, now }) => { await use(TestClock.adjust(Duration.seconds(2))); await use(TestClock.setTime(new Date('2020-01-01'))); });",
      ),
    ),
    errors: [report('autoClockMover'), report('autoDuration'), report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use, now }) => { await use(TestClock.adjust(2_000)); await clock.set(1577836800000); });",
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }) => { await use(TestClock.setTime(new Date(5))); await use(other); });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await use(TestClock.setTime(new Date(5))); await use(other); });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await clock.set(5); await use(other); });",
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }) => { await use(TestClock.setTime(new Date(x))); });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await use(TestClock.setTime(new Date(x))); });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async () => { await clock.set(new Date(x).getTime()); });",
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }) => { await use(TestClock.setTime(new Date('nope'))); });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await use(TestClock.setTime(new Date('nope'))); });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async () => { await clock.set(new Date('nope').getTime()); });",
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }) => { await use(TestClock.setTime(when)); });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await use(TestClock.setTime(when)); });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async () => { await clock.set(when); });",
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }) => { await use(TestClock.adjust(Duration.toMillis(d))); });",
    // The fix leaves work for a later pass of the same rule.
    followUp: true,
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await use(TestClock.adjust(Duration.toMillis(d))); });",
      ),
    ),
    errors: [report('autoClockMover'), report('autoDuration')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await use(TestClock.adjust(d)); });",
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }, extra) => { await use(TestClock.adjust(10)); });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }, extra) => { await use(TestClock.adjust(10)); });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({}, extra) => { await clock.advance(10); });",
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }: Ctx) => { await use(TestClock.adjust(10)); });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }: Ctx) => { await use(TestClock.adjust(10)); });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }: Ctx) => { await clock.advance(10); });",
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use, ...rest }) => { await use(TestClock.adjust(10)); });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use, ...rest }) => { await use(TestClock.adjust(10)); });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use, ...rest }) => { await clock.advance(10); });",
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async (ctx) => { await ctx.use(TestClock.adjust(10)); });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async (ctx) => { await ctx.use(TestClock.adjust(10)); });",
      ),
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }) => { await use(TestClock.adjust(10)); const o = { use: 1 }; const p = x.use; });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await use(TestClock.adjust(10)); const o = { use: 1 }; const p = x.use; });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async () => { await clock.advance(10); const o = { use: 1 }; const p = x.use; });",
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }) => { await use(TestClock.adjust(10)); const o = { use }; });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await use(TestClock.adjust(10)); const o = { use }; });",
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await clock.advance(10); const o = { use }; });",
      ),
    ),
  },
  {
    name: '[migrate-time] const clock = fakeClock({ now: 0 }); / await use(TestClock.adjust(10));',
    code: withHeader(
      lines('const clock = fakeClock({ now: 0 });', 'await use(TestClock.adjust(10));'),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(lines('const clock = fakeClock({ now: 0 });', 'await clock.advance(10);')),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }) => { await use(TestClock.adjust(10), 2); });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await use(TestClock.adjust(10), 2); });",
      ),
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }) => { await use(TestClock.adjust(10, 2)); });",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: 0 });',
        "const t = op('t')(async ({ use }) => { await use(TestClock.adjust(10, 2)); });",
      ),
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: "[migrate-time] const t = op('t')(async ({ use }) => { await use(TestClock.adjust(10)); });",
    code: withHeader("const t = op('t')(async ({ use }) => { await use(TestClock.adjust(10)); });"),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const x = TestClock.currentTimeMillis;',
    code: withHeader('const x = TestClock.currentTimeMillis;'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const x: Clock.Clock = c;',
    code: withHeader('const x: Clock.Clock = c;'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const x: TestClock.TestClock = c;',
    code: withHeader('const x: TestClock.TestClock = c;'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const x: Duration.Duration = 5;',
    code: withHeader('const x: Duration.Duration = 5;'),
    errors: [report('autoDuration')],
    output: withHeader('const x: number = 5;'),
  },
  {
    name: '[migrate-time] const x = Clock.currentTimeMillis;',
    code: withHeader('const x = Clock.currentTimeMillis;'),
    errors: [report('autoNow')],
    output: withHeader("const x = op('x')(async ({ now }) => now());"),
  },
  {
    name: '[migrate-time] const x = Clock.Clock;',
    code: withHeader('const x = Clock.Clock;'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const x = Duration.zero;',
    code: withHeader('const x = Duration.zero;'),
    errors: [report('autoDuration')],
    output: withHeader('const x = 0;'),
  },
  {
    name: '[migrate-time] const x = Duration.infinity;',
    code: withHeader('const x = Duration.infinity;'),
    errors: [report('autoDuration')],
    output: withHeader('const x = Infinity;'),
  },
  {
    name: '[migrate-time] const x = Duration.seconds(2) + Duration.millis(5);',
    code: withHeader('const x = Duration.seconds(2) + Duration.millis(5);'),
    errors: [report('autoDuration'), report('autoDuration')],
    output: withHeader('const x = 2_000 + 5;'),
  },
  {
    name: '[migrate-time] const x = Duration.weeks(2);',
    code: withHeader('const x = Duration.weeks(2);'),
    errors: [report('autoDuration')],
    output: withHeader('const x = 1_209_600_000;'),
  },
  {
    name: '[migrate-time] const x = Duration.toMillis((a, b));',
    code: withHeader('const x = Duration.toMillis((a, b));'),
    errors: [report('autoDuration')],
    output: withHeader('const x = (a, b);'),
  },
  {
    name: '[migrate-time] const x = 2 * Duration.toMillis(d);',
    code: withHeader('const x = 2 * Duration.toMillis(d);'),
    errors: [report('autoDuration')],
    output: withHeader('const x = 2 * d;'),
  },
  {
    name: "[migrate-time] const x = Effect.sleep('1 second');",
    code: withHeader("const x = Effect.sleep('1 second');"),
    errors: [report('autoDuration')],
    output: withHeader("const x = op('x')(async ({ sleep }) => { await sleep(1_000); });"),
  },
  {
    name: "[migrate-time] const x = Effect.sleep('1 second and 2 millis');",
    code: withHeader("const x = Effect.sleep('1 second and 2 millis');"),
    errors: [report('autoParseDuration')],
    output: withHeader(
      "const x = op('x')(async ({ sleep }) => { await sleep(parseDurationMs('1 second and 2 millis')); });",
    ),
  },
  {
    name: '[migrate-time] const x = Effect.sleep(`${n} seconds`);',
    code: withHeader('const x = Effect.sleep(`${n} seconds`);'),
    errors: [report('autoParseDuration')],
    output: withHeader(
      "const x = op('x')(async ({ sleep }) => { await sleep(parseDurationMs(`${n} seconds`)); });",
    ),
  },
  {
    name: '[migrate-time] const x = Effect.sleep(Duration.decode(d));',
    code: withHeader('const x = Effect.sleep(Duration.decode(d));'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] const x = Effect.sleep(Duration.seconds(1));',
    code: withHeader('const x = Effect.sleep(Duration.seconds(1));'),
    errors: [report('autoDuration')],
    output: withHeader("const x = op('x')(async ({ sleep }) => { await sleep(1_000); });"),
  },
  {
    name: '[migrate-time] const x = Effect.sleep(ms);',
    code: withHeader('const x = Effect.sleep(ms);'),
    errors: [report('autoDuration')],
    output: withHeader("const x = op('x')(async ({ sleep }) => { await sleep(ms); });"),
  },
  {
    name: '[migrate-time] const g = Effect.gen(function* () { yield* Effect.sleep(Duration.seconds(1)); });',
    code: withHeader(
      'const g = Effect.gen(function* () { yield* Effect.sleep(Duration.seconds(1)); });',
    ),
    errors: [report('autoDuration')],
    output: withHeader('const g = Effect.gen(function* () { yield* Effect.sleep(1_000); });'),
  },
  {
    name: '[migrate-time] const deps = { clock: () => fakeClock({ now: 0 }) };',
    code: withHeader('const deps = { clock: () => fakeClock({ now: 0 }) };'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(deps); }',
    // The fix leaves work for a later pass of the same rule.
    followUp: true,
    code: withHeader(
      'function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(deps); }',
    ),
    options: [{ runtimeFactoryImports: ['makeRuntime'] }],
    errors: [report('fallbackClock'), report('autoFakeClock')],
    output: withHeader(
      'function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(deps, { clock: fakeClock({ now: 0 }) }); }',
    ),
  },
  {
    name: '[migrate-time] function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(layer); }',
    // The fix leaves work for a later pass of the same rule.
    followUp: true,
    code: withHeader(
      'function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(layer); }',
    ),
    options: [{ runtimeFactoryImports: ['makeRuntime'] }],
    errors: [report('fallbackClock'), report('autoFakeClock')],
    output: withHeader(
      'function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }',
    ),
  },
  {
    name: '[migrate-time] function f() { const deps = { clock: () => fakeClock({ now: 0 }), other: 1 }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }',
    code: withHeader(
      'function f() { const deps = { clock: () => fakeClock({ now: 0 }), other: 1 }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }',
    ),
    options: [{ runtimeFactoryImports: ['makeRuntime'] }],
    errors: [report('autoFakeClock')],
    output: withHeader(
      'function f() { const deps = { other: 1 }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }',
    ),
  },
  {
    name: '[migrate-time] function f() { const deps = { a: 1, clock: () => fakeClock({ now: 0 }) }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }',
    code: withHeader(
      'function f() { const deps = { a: 1, clock: () => fakeClock({ now: 0 }) }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }',
    ),
    options: [{ runtimeFactoryImports: ['makeRuntime'] }],
    errors: [report('autoFakeClock')],
    output: withHeader(
      'function f() { const deps = { a: 1 }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }',
    ),
  },
  {
    name: '[migrate-time] function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }',
    code: withHeader(
      'function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }',
    ),
    options: [{ runtimeFactoryImports: ['makeRuntime'] }],
    errors: [report('autoFakeClock')],
    output: withHeader(
      'function f() { const deps = {  }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }',
    ),
  },
  {
    name: '[migrate-time] function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; makeRuntime(a); return makeRuntime(b); }',
    code: withHeader(
      'function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; makeRuntime(a); return makeRuntime(b); }',
    ),
    options: [{ runtimeFactoryImports: ['makeRuntime'] }],
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: "[migrate-time] function f() { const deps = { clock: () => fakeClock({ now: 0 }), ['clock']: () => 1 }; return makeRuntime(...layers); }",
    code: withHeader(
      "function f() { const deps = { clock: () => fakeClock({ now: 0 }), ['clock']: () => 1 }; return makeRuntime(...layers); }",
    ),
    options: [{ runtimeFactoryImports: ['makeRuntime'] }],
    errors: [report('fallbackClock')],
    output: null,
  },
];

runRuleCases('migrate-time', migrateTimeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
