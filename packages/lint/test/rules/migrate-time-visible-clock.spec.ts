import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

const HEADER = "import { Effect, TestClock } from 'effect';";
const lines = (...rows: readonly string[]): string => [HEADER, ...rows].join('\n');
const MOVER = "op('moves')(async ({ use }) => { await use(TestClock.adjust(1000)); })";
const movedBy = (clock: string): string =>
  `op('moves')(async () => { await ${clock}.advance(1000); })`;
const testOf = (clock: string, program: string): string =>
  `it('${clock}', async () => { const ${clock} = fakeClock(); await run(${program}, {}, { clock: ${clock} }); });`;
const OWNER = testOf('clock', 'program');

const stays = (name: string, ...rows: readonly string[]): InvalidCase => ({
  name: `[migrate-time] ${name}`,
  code: lines(...rows),
  errors: [report('fallbackClock')],
  output: null,
});

const valid: ValidCase[] = [
  {
    name: '[migrate-time] [VCL-10] a provided parameter with the name of the clock of another test',
    code: lines('function serve(clock) { return run(Effect.provide(program, clock), {}); }', OWNER),
  },
  {
    name: '[migrate-time] [VCL-14] a parameter hides the imported constructor',
    code: lines(
      "import { fakeClock } from '@better-effect/test';",
      'function serve(fakeClock) { const clock = fakeClock(); return run(Effect.provide(program, clock), {}); }',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-time] [VCL-01] two tests move their own clocks',
    code: lines(testOf('clock', MOVER), testOf('testClock', MOVER)),
    errors: [report('autoClockMover'), report('autoClockMover')],
    output: lines(testOf('clock', movedBy('clock')), testOf('testClock', movedBy('testClock'))),
  },
  stays('[VCL-02] a module constant beside one test', `const program = ${MOVER};`, OWNER),
  stays(
    '[VCL-03] a describe block beside one test',
    `describe('moves', () => { const program = ${MOVER}; ${OWNER} });`,
  ),
  stays(
    '[VCL-04] a test that stays because of its return type',
    `plugin.effect('b', (): Program => ${MOVER});`,
    OWNER,
  ),
  stays(
    '[VCL-05] a test inside a suite that stays',
    `plugin.layer(live)('suite', (it) => { it.effect('b', () => ${MOVER}); });`,
    OWNER,
  ),
  {
    name: '[migrate-time] [VCL-06] [regression] the block that declares the only clock',
    code: lines(testOf('clock', MOVER)),
    errors: [report('autoClockMover')],
    output: lines(testOf('clock', movedBy('clock'))),
  },
  {
    name: '[migrate-time] [VCL-07] [regression] an exported clock at the top of the module',
    code: lines('export const clock = fakeClock();', `export const program = ${MOVER};`),
    errors: [report('autoClockMover')],
    output: lines(
      'export const clock = fakeClock();',
      `export const program = ${movedBy('clock')};`,
    ),
  },
  stays(
    '[VCL-08] a parameter hides the clock of the module',
    'const clock = fakeClock();',
    `const make = (clock) => ${MOVER};`,
  ),
  stays(
    '[VCL-09] [regression] two clocks in one block',
    'const a = fakeClock();',
    'const b = fakeClock();',
    `const program = ${MOVER};`,
  ),
  {
    name: '[migrate-time] [VCL-11] the clock of the module is provided beside a test with its own',
    code: lines(
      'const fixedClock = fakeClock();',
      'const result = await run(Effect.provide(program, fixedClock), {});',
      OWNER,
    ),
    errors: [report('autoFakeClock')],
    output: lines(
      'const fixedClock = fakeClock();',
      'const result = await run(program, {}, { clock: fixedClock });',
      OWNER,
    ),
  },
  stays(
    '[VCL-12] a clock inside the value of a constant with the same name',
    'const clock = make(() => { const clock = fakeClock(); return clock; });',
    `const program = ${MOVER};`,
  ),
  stays(
    '[VCL-13] a default value cannot read a clock of the body',
    'const t = async ({ use }, first = use(TestClock.adjust(1000))) => { const clock = fakeClock(); await first; };',
  ),
  {
    name: '[migrate-time] [VCL-15] a renamed clock constructor',
    code: lines(
      "import { fakeClock as makeTime } from '@better-effect/test';",
      'const clock = makeTime();',
      'run(Effect.provide(program, clock), {});',
    ),
    errors: [report('autoFakeClock')],
    output: lines(
      "import { fakeClock as makeTime } from '@better-effect/test';",
      'const clock = makeTime();',
      'run(program, {}, { clock });',
    ),
  },
];

runRuleCases('migrate-time', migrateTimeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
