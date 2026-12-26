import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

const HEADER = "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const invalid: InvalidCase[] = [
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
        '  await clock.setTime(NOW_MS);',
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
        '  await clock.setTime(1704067200000);',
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
        '  await clock.setTime(new Date(start + 1000).getTime());',
        '  await clock.setTime(0);',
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
        "  await clock.setTime(new Date('nope').getTime());",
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
        '  await clock.setTime(NOW_MS + 5);',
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
];

runRuleCases(
  'migrate-time',
  migrateTimeRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
