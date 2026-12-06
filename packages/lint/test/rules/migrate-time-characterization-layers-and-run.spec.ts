import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

const HEADER =
  "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nimport { fakeClock, op, run } from '@better-effect/core';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [];

const invalid: InvalidCase[] = [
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
];

runRuleCases('migrate-time', migrateTimeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
