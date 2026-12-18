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
        "const t = op('t')(async ({ use, now }) => { await use(TestClock.adjust(2_000)); await clock.setTime(1577836800000); });",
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
        "const t = op('t')(async ({ use }) => { await clock.setTime(5); await use(other); });",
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
        "const t = op('t')(async () => { await clock.setTime(new Date(x).getTime()); });",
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
        "const t = op('t')(async () => { await clock.setTime(new Date('nope').getTime()); });",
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
        "const t = op('t')(async () => { await clock.setTime(when); });",
      ),
    ),
  },
  {
    name: "[migrate-time] const clock = fakeClock({ now: 0 }); / const t = op('t')(async ({ use }) => { await use(TestClock.adjust(Duration.toMillis(d))); });",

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
];

runRuleCases('migrate-time', migrateTimeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
