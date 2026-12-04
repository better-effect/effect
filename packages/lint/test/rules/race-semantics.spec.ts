import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { raceSemanticsRule } from '../../src/rules/race-semantics.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] valid: `any` is the first-success combinator and needs no confirmation',
    code: lines(
      "import { any, op } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const win = any([a, b]);',
    ),
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] valid: `Promise.race` and a `race` of another library',
    code: lines(
      "import { race } from 'some-async-lib';",
      'export async function plain(): Promise<number> {',
      '  const first = await Promise.race([Promise.resolve(1), Promise.resolve(2)]);',
      '  return first + (await race([1, 2]));',
      '}',
    ),
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] exceptional: a local binding shadows the import',
    code: lines(
      "import { race } from '@better-effect/core';",
      'export function shadowed(race: (xs: number[]) => number): number {',
      '  return race([1, 2]);',
      '}',
      'export function local(): number {',
      '  const race = (xs: number[]): number => xs.length;',
      '  return race([1]);',
      '}',
      'export const keep = typeof race;',
    ),
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] exceptional: a type-only import and a reference that is not a call',
    code: lines(
      "import type { race as raceType } from '@better-effect/core';",
      "import { race } from '@better-effect/core';",
      'export type Shape = typeof raceType;',
      'export const handle = race;',
      'export { race as reexported };',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] `race([a, b])` with core `race` is reported',
    code: lines(
      "import { op, race } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const first = race([a, b]);',
    ),
    errors: [suggest(reportAt('raceSemantics', 4, 22), [])],
    output: null,
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] an aliased import is followed',
    code: lines(
      "import { op, race as first } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const win = first([a, b]);',
    ),
    errors: [suggest(reportAt('raceSemantics', 4, 20), [])],
    output: null,
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] a namespace member and a call with options and a record are reported',
    code: lines(
      "import * as core from '@better-effect/core';",
      'const a = core.op()(async () => 1);',
      'export const one = core.race([a]);',
      'export const two = core.race({ x: a, y: a });',
    ),
    errors: [
      suggest(reportAt('raceSemantics', 3, 20), []),
      suggest(reportAt('raceSemantics', 4, 20), []),
    ],
    output: null,
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] every call is reported, also inside an op body',
    code: lines(
      "import { op, race } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const main = op()(async ({ use }) => {',
      '  const x = await use(race([a, b]));',
      '  const y = await use(race([b, a]));',
      '  return x + y;',
      '});',
    ),
    errors: [
      suggest(reportAt('raceSemantics', 5, 23), []),
      suggest(reportAt('raceSemantics', 6, 23), []),
    ],
    output: null,
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] same output in all hosts',
    code: lines(
      "import { op, race } from '@better-effect/core';",
      "const left = op()(async () => 'l');",
      "const right = op()(async () => 'r');",
      'export const winner = race([left, right]);',
    ),
    errors: [suggest(reportAt('raceSemantics', 4, 23), [])],
    output: null,
  },
];

runRuleCases(
  'race-semantics',
  raceSemanticsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
