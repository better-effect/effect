import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const HEADER = "import { Effect } from 'effect';";
const OWNER =
  "it('b', async () => { const clock = fakeClock(); assertOk(await run(other, {}, { clock })); });";
const PROVIDED = 'Effect.provide(program, clock)';
const PARAMETER = 'function serve(clock) { return run(Effect.provide(program, clock), {}); }';
const TEST =
  "it('a', async () => { const testClock = fakeClock(); assertOk(await run(Effect.provide(program, clock), {}, { clock: testClock })); });";
const MODULE = 'const clock = makeDeps();';
const lines = (...rows: readonly string[]): string => [HEADER, ...rows].join('\n');

function deps(name: string, ...rows: readonly string[]): InvalidCase {
  const code = lines(...rows);
  return {
    name: `[migrate-run] ${name}`,
    code,
    errors: [report('autoRunProvide')],
    output: code.replace(`${PROVIDED}, {}`, 'program, clock'),
  };
}

const OUTER = 'const clock = fakeClock();';
const CALL = 'run(Effect.provide(program, clock), {})';
const TWICE = `const pair = [${CALL}, ${CALL}];`;

const invalid: InvalidCase[] = [
  deps('[VCR-01] [regression] a parameter alone', PARAMETER),
  deps('[VCR-02] a parameter beside a test clock', PARAMETER, OWNER),
  deps('[VCR-03] [regression] module deps with a separate option', MODULE, TEST),
  deps('[VCR-04] module deps beside a test clock', MODULE, TEST, OWNER),
  deps(
    '[VCR-05] a parameter hides an outer layer',
    "import { TestClock as T } from 'effect/testing';",
    'const clock = T.layer();',
    PARAMETER,
  ),
  deps(
    '[VCR-06] a default argument sees deps outside the body',
    MODULE,
    'function serve(first = run(Effect.provide(program, clock), {})) { const clock = fakeClock(); return first; }',
  ),
  deps(
    '[VCR-07] a parameter hides the imported clock constructor',
    "import { fakeClock } from '@better-effect/test';",
    'function serve(fakeClock) { const clock = fakeClock(); return run(Effect.provide(program, clock), {}); }',
  ),
  deps(
    '[VCR-08] unbound deps beside a test clock',
    'run(Effect.provide(program, clock), {});',
    OWNER,
  ),
  {
    name: '[migrate-run] [VCR-09] standalone provide beside a test clock',
    code: lines(MODULE, `const provided = ${PROVIDED};`, OWNER),
    errors: [report('autoRunProvide')],
    output: lines(MODULE, 'const provided = provide(program, clock);', OWNER),
  },
  deps('[VCR-12] a nested const hides a clock', OUTER, `{ ${MODULE} ${CALL}; }`),
  deps(
    '[VCR-13] a var in a nested block hides a clock',
    OUTER,
    `function serve() { if (ok) { var clock = makeDeps(); } return ${CALL}; }`,
  ),
  deps('[VCR-14] an enum hides a clock', OUTER, `{ enum clock { Tick } ${CALL}; }`),
  deps(
    '[VCR-15] a namespace beside a test clock',
    'namespace clock { export const tick = 1; }',
    `${CALL};`,
    OWNER,
  ),
  deps(
    '[VCR-16] module deps one function deeper',
    MODULE,
    `function serve() { return () => ${CALL}; }`,
    OWNER,
  ),
  {
    name: '[migrate-run] [VCR-17] two sites in one statement',
    code: lines(MODULE, TWICE, OWNER),
    errors: [report('autoRunProvide'), report('autoRunProvide')],
    output: lines(MODULE, 'const pair = [run(program, clock), run(program, clock)];', OWNER),
  },
  deps(
    '[VCR-18] an imported dependency with a local alias',
    "import { deps as clock } from './deps';",
    `${CALL};`,
    OWNER,
  ),
];

const valid: ValidCase[] = [
  {
    name: '[migrate-run] [VCR-10] [regression] a real clock in an enclosing scope',
    code: lines(
      "import { fakeClock as makeTime } from '@better-effect/test';",
      'const clock = makeTime();',
      'function serve() { return run(Effect.provide(program, clock), {}); }',
      OWNER,
    ),
  },
  {
    name: '[migrate-run] [VCR-11] [regression] a layer stays a clock beside another clock',
    code: lines(
      "import { TestClock as T } from 'effect/testing';",
      'const clock = T.layer();',
      'const second = fakeClock();',
      'run(Effect.provide(program, clock), {});',
    ),
  },
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
