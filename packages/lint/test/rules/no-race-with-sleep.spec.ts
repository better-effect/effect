import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { lintWith } from '../support/parse.ts';
import { noRaceWithSleepRule } from '../../src/rules/no-race-with-sleep.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const source = (...rows: string[]): string =>
  lines(
    "import { op, race } from '@better-effect/core';",
    "const loadUser = op('loadUser')(async () => 'ann');",
    ...rows,
  );
const hit = (line: number, column: number, racers: string, delay: string): ExpectedReport => ({
  ...reportAt('raceWithSleep', line, column, {
    race: `race([${racers}])`,
    replacement: `timeout(loadUser, ${delay})`,
  }),
  suggestions: [],
});

const SLEEP_OP = "const sleepOp = (ms: number) => op('sleepOp')(async (ctx) => ctx.sleep(ms));";
const NAP = "const nap = op('nap')(async (ctx) => ctx.sleep(1_000));";
const LIMIT = 'const LIMIT = 5;';
const LIMIT_NAP = "const nap = op('nap')(async (ctx) => ctx.sleep(LIMIT * 1_000));";
const INLINE_NAP = "op('nap')(async (ctx) => { await ctx.sleep(250); })";

const HELPER_RACE = source(SLEEP_OP, 'export const out = race([loadUser, sleepOp(5_000)]);');
const HELPER_RACE_MESSAGE =
  "`race([loadUser, sleepOp(5_000)])` is a hand-written timeout, so callers never see a `TimeoutLimitError`. Fix: Replace `race([loadUser, sleepOp(5_000)])` with `timeout(loadUser, 5_000)`. Add `TimeoutLimitError` to the op's `errors`";

const valid: ValidCase[] = [
  {
    name: '[NR-06] a race of two real ops is kept',
    code: source(
      "const loadCopy = op('loadCopy')(async () => 'bob');",
      'export const out = race([loadUser, loadCopy]);',
    ),
  },
  {
    name: '[NR-07] an op that sleeps and then returns a value is real work',
    code: source(
      "const late = op('late')(async (ctx) => { await ctx.sleep(10); return 'late'; });",
      'export const out = race([loadUser, late]);',
    ),
  },
  {
    name: '[NR-07] an op that does not await its sleep is no sleeper',
    code: source(
      "const loose = op('loose')(async (ctx) => { ctx.sleep(1); });",
      'export const out = race([loadUser, loose]);',
    ),
  },
  {
    name: '[NR-08] a race of two sleepers has no work to time out',
    code: source(SLEEP_OP, 'export const out = race([sleepOp(1), sleepOp(2)]);'),
  },
  {
    name: '[NR-09] a race of three racers is kept',
    code: source(NAP, 'export const out = race([loadUser, loadUser, nap]);'),
  },
  {
    name: '[NR-10] a sleeper from another file is not read',
    code: source("import { nap } from './nap.ts';", 'export const out = race([loadUser, nap]);'),
  },
  {
    name: '[NR-11] a parameter named `race` shadows the import',
    code: source(
      NAP,
      'export const out = (race: (racers: unknown[]) => unknown) => race([loadUser, nap]);',
    ),
  },
  {
    name: '[NR-11] `Promise.race` is not the core race',
    code: source(NAP, 'export const out = Promise.race([loadUser, nap]);'),
  },
  {
    name: '[NR-11] `race` of another library is not the core race',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { race } from 'some-async-lib';",
      "const loadUser = op('loadUser')(async () => 'ann');",
      NAP,
      'export const out = race([loadUser, nap]);',
    ),
  },
  {
    name: '[NR-12] an array held in a variable is not read',
    code: source(NAP, 'const racers = [loadUser, nap];', 'export const out = race(racers);'),
  },
  {
    name: '[NR-12] an array with a spread is kept',
    code: source(NAP, 'const rest = [loadUser];', 'export const out = race([nap, ...rest]);'),
  },
  {
    name: '[NR-12] a race of one racer is kept',
    code: source(NAP, 'export const out = race([nap]);'),
  },
  {
    name: '[NR-15] a parameter that shadows the sleeper is not the sleeper',
    code: source(NAP, 'export const pick = (nap: typeof loadUser) => race([loadUser, nap]);'),
  },
  {
    name: '[NR-16] a delay computed from the helper parameter has no text at the call',
    code: source(
      "const pause = (sec: number) => op('pause')(async (ctx) => ctx.sleep(sec * 1_000));",
      'export const out = race([loadUser, pause(5)]);',
    ),
  },
  {
    name: '[NR-17] a parameter with a default has no delay when the argument is missing',
    code: source(
      "const nap = (ms = 100) => op('nap')(async (ctx) => ctx.sleep(ms));",
      'export const out = race([loadUser, nap()]);',
    ),
  },
  {
    name: '[NR-17] a parameter with a default is not mapped to a passed argument',
    code: source(
      "const nap = (ms = 100) => op('nap')(async (ctx) => ctx.sleep(ms));",
      'export const out = race([loadUser, nap(5)]);',
    ),
  },
  {
    name: '[NR-18] a spread argument gives no delay',
    code: source(
      SLEEP_OP,
      'const delays: [number] = [5_000];',
      'export const out = race([loadUser, sleepOp(...delays)]);',
    ),
  },
  {
    name: '[NR-21] a parameter that shadows the delay name changes its meaning',
    code: source(LIMIT, LIMIT_NAP, 'export const pick = (LIMIT: number) => race([loadUser, nap]);'),
  },
  {
    name: '[NR-23] a sleeper bound by `let` is not read',
    code: source(
      "let nap = op('nap')(async (ctx) => ctx.sleep(1_000));",
      'export const out = race([loadUser, nap]);',
    ),
  },
  {
    name: '[NR-25] a delay that is awaited has no text at the call',
    code: source(
      "const loadDelay = op('loadDelay')(async () => 5);",
      "const nap = op('nap')(async (ctx) => ctx.sleep(await ctx.use(loadDelay)));",
      'export const out = race([loadUser, nap]);',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[NR-01] a sleeper made by a helper of the file is reported',
    code: HELPER_RACE,
    errors: [hit(4, 20, 'loadUser, sleepOp(5_000)', '5_000')],
    output: null,
  },
  {
    name: '[NR-01] aliased imports of `race` and `op` are followed',
    code: lines(
      "import { op as build, race as first } from '@better-effect/core';",
      "const loadUser = build('loadUser')(async () => 'ann');",
      "const nap = build('nap')(async (ctx) => ctx.sleep(1_000));",
      'export const out = first([loadUser, nap]);',
    ),
    errors: [
      {
        ...reportAt('raceWithSleep', 4, 20, {
          race: 'first([loadUser, nap])',
          replacement: 'timeout(loadUser, 1_000)',
        }),
        suggestions: [],
      },
    ],
    output: null,
  },
  {
    name: '[NR-01] a namespace import of `race` is followed',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import * as core from '@better-effect/core';",
      "const loadUser = op('loadUser')(async () => 'ann');",
      "const nap = op('nap')(async (ctx) => ctx.sleep(1_000));",
      'export const out = core.race([loadUser, nap]);',
    ),
    errors: [
      {
        ...reportAt('raceWithSleep', 5, 20, {
          race: 'core.race([loadUser, nap])',
          replacement: 'timeout(loadUser, 1_000)',
        }),
        suggestions: [],
      },
    ],
    output: null,
  },
  {
    name: '[NR-02] the sleeper is the first racer',
    code: source(SLEEP_OP, 'export const out = race([sleepOp(5_000), loadUser]);'),
    errors: [hit(4, 20, 'sleepOp(5_000), loadUser', '5_000')],
    output: null,
  },
  {
    name: '[NR-03] the sleeper is a `const` op',
    code: source(NAP, 'export const out = race([loadUser, nap]);'),
    errors: [hit(4, 20, 'loadUser, nap', '1_000')],
    output: null,
  },
  {
    name: '[NR-04] the sleeper is built inline and awaits its sleep',
    code: source(`export const out = race([loadUser, ${INLINE_NAP}]);`),
    errors: [hit(3, 20, `loadUser, ${INLINE_NAP}`, '250')],
    output: null,
  },
  {
    name: '[NR-05] the context of the sleeper is destructured',
    code: source(
      "const nap = op('nap')(async ({ sleep }) => { await sleep(1_000); });",
      'export const out = race([loadUser, nap]);',
    ),
    errors: [hit(4, 20, 'loadUser, nap', '1_000')],
    output: null,
  },
  {
    name: '[NR-19] a sleeper `const` inside a function is followed',
    code: source(
      'export function load() {',
      "  const nap = op('nap')(async (ctx) => ctx.sleep(1_000));",
      '  return race([loadUser, nap]);',
      '}',
    ),
    errors: [hit(5, 10, 'loadUser, nap', '1_000')],
    output: null,
  },
  {
    name: '[NR-20] a delay that names a `const` the call also sees keeps its text',
    code: source(LIMIT, LIMIT_NAP, 'export const out = race([loadUser, nap]);'),
    errors: [hit(5, 20, 'loadUser, nap', 'LIMIT * 1_000')],
    output: null,
  },
  {
    name: '[NR-22] a `const` that holds the call of a sleep helper is followed',
    code: source(
      SLEEP_OP,
      'const nap = sleepOp(5_000);',
      'export const out = race([loadUser, nap]);',
    ),
    errors: [hit(5, 20, 'loadUser, nap', '5_000')],
    output: null,
  },
  {
    name: '[NR-24] a sleep helper that is a function declaration is followed',
    code: source(
      "function sleepOp(ms: number) { return op('sleepOp')(async (ctx) => ctx.sleep(ms)); }",
      'export const out = race([loadUser, sleepOp(5_000)]);',
    ),
    errors: [hit(4, 20, 'loadUser, sleepOp(5_000)', '5_000')],
    output: null,
  },
];

runRuleCases(
  'no-race-with-sleep',
  noRaceWithSleepRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-race-with-sleep report', () => {
  it('[NR-01] the message names the race, the `timeout` call and the error to declare', () => {
    const found = lintWith(noRaceWithSleepRule, HELPER_RACE);
    expect(found.map((message) => message.message)).toStrictEqual([HELPER_RACE_MESSAGE]);
  });

  it('[NR-13] a report has no fix and no suggestion', () => {
    const found = lintWith(noRaceWithSleepRule, HELPER_RACE);
    expect(found.map(({ fix, suggestions }) => ({ fix, suggestions }))).toStrictEqual([
      { fix: undefined, suggestions: undefined },
    ]);
  });
});
