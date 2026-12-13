import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

const HEADER =
  "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nimport { fakeClock, op, run } from '@better-effect/core';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;

const valid: ValidCase[] = [];

const invalid: InvalidCase[] = [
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
