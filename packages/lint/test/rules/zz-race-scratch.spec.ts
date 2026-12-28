import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { noRaceWithSleepRule } from '../../src/rules/no-race-with-sleep.ts';

const source = (...rows: string[]): string =>
  [
    "import { op, race } from '@better-effect/core';",
    "const work = op('work')(async () => 'ann');",
    "const pause = (ms: number) => op('nap')(async (ctx) => ctx.sleep(ms));",
    ...rows,
  ].join('\n');

const silent = (name: string, ...rows: string[]): ValidCase => ({ name, code: source(...rows) });

const named = (
  name: string,
  racers: string,
  moved: string,
  delay: string,
  ...rows: string[]
): InvalidCase => ({
  name,
  code: source(...rows),
  errors: [
    {
      messageId: 'raceWithSleep',
      data: { race: `race([${racers}])`, replacement: `timeout(${moved}, ${delay})` },
    },
  ],
  output: null,
});

const READ_LIMIT = "const nap = op('n')(async (ctx) => ctx.sleep(limit));";
const READ_MS = "const nap = op('n')(async (ctx) => ctx.sleep(ms));";
const READ_CFG = "const nap = op('n')(async (ctx) => ctx.sleep(cfg.ms));";
const RACE = 'export const out = race([work, nap]);';

const valid: ValidCase[] = [
  silent(
    'W03',
    'let ms = 10;',
    'function change() { ms = 40; }',
    'const nap = pause(ms);',
    'change();',
    'export const out = race([nap, work]);',
  ),
  silent('W05', 'let ms = 10;', 'const nap = pause(ms);', 'race([(ms = 40, work), nap]);'),
  silent('W06', 'let ms = 10;', 'const nap = pause(ms);', 'race([nap, (ms = 40, work)]);'),
  silent('W11', 'let ms = 10;', 'race([pause(ms), (ms = 40, work)]);'),
  silent(
    'W12',
    "function changed(ms: number, tag = (ms = 40)) { return op('n')(async (ctx) => ctx.sleep(ms)); }",
    'race([work, changed(10)]);',
  ),
  silent('L01', 'let ms = 10;', READ_MS, RACE, 'ms = 40;'),
  silent('L02', 'const cfg = { ms: 10 };', READ_CFG, 'race([nap, work]);', 'cfg.ms = 40;'),
  silent(
    'L07',
    'let n = 0;',
    'const box = { valueOf() { return ++n; } };',
    'const nap = pause(+box);',
    RACE,
  ),
  silent('N06', 'let ms = 10;', READ_MS, 'function change() { ms = 40; }', RACE, 'change();'),
  silent('N07', 'const cfg = { ms: 10 };', READ_CFG, RACE, '[cfg.ms] = [40];'),
  silent('N10', 'const n: number = n + 1;', 'const nap = pause(n * 2);', RACE),
  silent(
    'N11',
    'var a: number = b * 2;',
    'var b: number = a * 2;',
    'const nap = pause(a + 1);',
    RACE,
  ),
  silent('T02', READ_LIMIT, '(() => race([work, nap]))();', 'const limit = 10;'),
  silent(
    'T10',
    READ_LIMIT,
    '(function () { race([work, nap]); }).call(null);',
    'const limit = 10;',
  ),
  silent(
    'T11',
    READ_LIMIT,
    '(function () { race([work, nap]); }).apply(null, []);',
    'const limit = 10;',
  ),
  silent(
    'T13',
    READ_LIMIT,
    'const build = () => race([work, nap]);',
    'build();',
    'const limit = 10;',
  ),
  silent(
    'T06',
    READ_LIMIT,
    'export function go(out = race([work, nap]), other = 1) { return out; }',
    'go();',
    'const limit = 10;',
  ),
  silent('direct early read', READ_LIMIT, RACE, 'const limit = 10;'),
  silent(
    'T12',
    READ_LIMIT,
    'function build() { return race([work, nap]); }',
    'build();',
    'const limit = 10;',
  ),
  silent('T14', READ_LIMIT, '[1].map(() => race([work, nap]));', 'const limit = 10;'),
  silent('T15', READ_LIMIT, 'new (function () { race([nap, work]); })();', 'const limit = 10;'),
  silent(
    'hoisted builder called before its position',
    READ_LIMIT,
    'build();',
    'const limit = 10;',
    'function build() { return race([work, nap]); }',
  ),
];

const invalid: InvalidCase[] = [
  named(
    'N01',
    "pause(5), op('a')(async () => 1)",
    "op('a')(async () => 1)",
    '5',
    "race([pause(5), op('a')(async () => 1)]);",
  ),
  named(
    'N02',
    'pause(5), fetchUser(1)',
    'fetchUser(1)',
    '5',
    "const fetchUser = (id: number) => op('f')(async () => id);",
    'race([pause(5), fetchUser(1)]);',
  ),
  named(
    'N03',
    'pause(5), api.load',
    'api.load',
    '5',
    'const api = { load: work };',
    'race([pause(5), api.load]);',
  ),
  named(
    'T08',
    'work, nap',
    'work',
    'limit',
    READ_LIMIT,
    'const build = () => race([work, nap]);',
    'const limit = 10;',
    'build();',
  ),
  named(
    'T16',
    'work, nap',
    'work',
    'limit',
    READ_LIMIT,
    'function build() { return race([work, nap]); }',
    'const limit = 10;',
    'build();',
  ),
  named(
    'D01',
    'work, pause(cfg.ms)',
    'work',
    'cfg.ms',
    'const cfg = { ms: 10 };',
    'race([work, pause(cfg.ms)]);',
  ),
  named(
    'D02',
    'pause(cfg.ms), work',
    'work',
    'cfg.ms',
    'const cfg = { ms: 10 };',
    'race([pause(cfg.ms), work]);',
  ),
  named(
    'D05',
    "work, pause(cfg['ms'])",
    'work',
    "cfg['ms']",
    'const cfg = { ms: 10 };',
    "race([work, pause(cfg['ms'])]);",
  ),
  named(
    'A02',
    'work, nap',
    'work',
    'LIMIT * 1000',
    'const LIMIT = 5;',
    'const nap = pause(LIMIT * 1000);',
    RACE,
  ),
  named(
    'B02',
    'work, nap',
    'work',
    'limit',
    READ_LIMIT,
    'const [[limit = 10, out = race([work, nap])]] = [[]] as const;',
  ),
];

runRuleCases(
  'no-race-with-sleep',
  noRaceWithSleepRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
