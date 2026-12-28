import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { noRaceWithSleepRule } from '../../src/rules/no-race-with-sleep.ts';

const source = (...rows: string[]): string =>
  [
    "import { op, race } from '@better-effect/core';",
    "const loadUser = op('loadUser')(async () => 'ann');",
    ...rows,
  ].join('\n');

const SHADOW =
  "const pause = (ms: number) => op('pause')(async ({ sleep, attempt: ms }) => sleep(ms));";
const NAP = "const nap = op('nap')(async (ctx) => ctx.sleep(5));";
const LATE = "const x = op('x')(async (ctx) => ctx.sleep(limit));";

const silent = (name: string, ...rows: string[]): ValidCase => ({ name, code: source(...rows) });

const reported = (
  name: string,
  rows: readonly string[],
  column: number,
  race: string,
  replacement: string,
): InvalidCase => ({
  name,
  code: source(...rows),
  errors: [
    {
      ...reportAt('raceWithSleep', rows.length + 2, column, { race, replacement }),
      suggestions: [],
    },
  ],
  output: null,
});

const valid: ValidCase[] = [
  silent('F01 shadowed delay, sleeper second', SHADOW, 'race([loadUser, pause(5000)]);'),
  silent('F02 shadowed delay, sleeper first', SHADOW, 'race([pause(5000), loadUser]);'),
  silent(
    'F03 shadowed delay, stored result',
    SHADOW,
    'const held = pause(5000);',
    'race([loadUser, held]);',
  ),
  silent(
    'F04 shadowed delay, function declaration with aliased sleep',
    "function pause(ms: number) { return op('pause')(async ({ sleep: wait, attempt: ms }) => wait(ms)); }",
    'race([loadUser, pause(5000)]);',
  ),
  silent(
    'F05 shadowed delay, second parameter',
    'const pause = (tag: string, ms: number) => op(tag)(async ({ sleep, attempt: ms }) => sleep(ms));',
    "race([loadUser, pause('p', 5000)]);",
  ),
  silent(
    'computed context delay',
    "const x = op('x')(async (ctx) => ctx.sleep(ctx.attempt));",
    'race([loadUser, x]);',
  ),
  silent('F09 delay declared after the race', LATE, 'race([loadUser, x]);', 'const limit = 10;'),
];

const invalid: InvalidCase[] = [
  reported(
    'F06 comma work, sleeper second',
    [NAP, 'race([(tick(), loadUser), nap]);'],
    1,
    'race([(tick(), loadUser), nap])',
    'timeout((tick(), loadUser), 5)',
  ),
  reported(
    'F07 comma work, sleeper first',
    [NAP, 'race([nap, (tick(), loadUser)]);'],
    1,
    'race([nap, (tick(), loadUser)])',
    'timeout((tick(), loadUser), 5)',
  ),
  reported(
    'F08 longer comma work',
    [NAP, 'race([(tick(), tock(), loadUser), nap]);'],
    1,
    'race([(tick(), tock(), loadUser), nap])',
    'timeout((tick(), tock(), loadUser), 5)',
  ),
  reported(
    'delay declared between the op and the race',
    [LATE, 'const limit = 10;', 'race([loadUser, x]);'],
    1,
    'race([loadUser, x])',
    'timeout(loadUser, limit)',
  ),
  reported(
    'race deferred in a function declared before the delay',
    [LATE, 'const go = () => race([loadUser, x]);', 'const limit = 10;'],
    18,
    'race([loadUser, x])',
    'timeout(loadUser, limit)',
  ),
];

runRuleCases(
  'no-race-with-sleep-review',
  noRaceWithSleepRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
