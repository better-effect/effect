import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { noPromiseAllInOpRule } from '../../src/rules/no-promise-all-in-op.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
  {
    name: '[no-promise-all-in-op] valid: the combinators outside an op body, and other `Promise` statics inside one',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare const jobs: readonly (() => Promise<number>)[];',
      'export async function plain(): Promise<number[]> {',
      '  return Promise.all(jobs.map((job) => job()));',
      '}',
      'export const main = op()(async () => {',
      '  const ready = await Promise.resolve(1);',
      "  const none = Promise.reject(new Error('x')).catch(() => 0);",
      '  return [ready, await none];',
      '});',
    ),
  },
  // @rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
  {
    name: '[no-promise-all-in-op] valid: a local binding named `Promise` is not the global',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { Promise } from './own-promise.ts';",
      'export const main = op()(async () => {',
      '  return Promise.all([1, 2]);',
      '});',
      'export const other = op()(async () => {',
      '  const Promise = { all: (xs: number[]) => xs };',
      '  return Promise.all([3]);',
      '});',
    ),
  },
  // @rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
  {
    name: '[no-promise-all-in-op] valid: an airlock callback is promise land, not an op body',
    code: lines(
      "import { airlock } from '@better-effect/core';",
      'declare function classify(e: unknown): never;',
      'export const loadBoth = airlock({ classify })(async (signal) => {',
      '  const [a, b] = await Promise.all([',
      "    fetch('https://a.test', { signal }),",
      "    fetch('https://b.test', { signal }),",
      '  ]);',
      '  return [a.status, b.status];',
      '});',
    ),
  },
  // @rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:suggest @QG-10 @DL-59
  {
    name: '[no-promise-all-in-op] idempotent: the code produced by the suggestion is clean',
    code: lines(
      "import { all, op } from '@better-effect/core';",
      "const left = op()(async () => 'l');",
      "const right = op()(async () => 'r');",
      'export const pair = op()(async ({ use }) => {',
      '  const [l, r] = await use(all([left, right]));',
      '  return l + r;',
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:suggest @QG-10 @DL-59
  {
    name: '[no-promise-all-in-op] `Promise.all` over `use` calls is reported and the core `all` is suggested',
    code: lines(
      "import { all, op } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const main = op()(async ({ use }) => {',
      '  const [x, y] = await Promise.all([use(a), use(b)]);',
      '  return x + y + (typeof all);',
      '});',
    ),
    errors: [
      suggest(reportAt('promiseCombinator', 5, 24), [
        {
          messageId: 'useCombinator',
          output: lines(
            "import { all, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'const b = op()(async () => 2);',
            'export const main = op()(async ({ use }) => {',
            '  const [x, y] = await use(all([a, b]));',
            '  return x + y + (typeof all);',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
  {
    name: '[no-promise-all-in-op] the same code without the core `all` imported is reported without suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const main = op()(async ({ use }) => {',
      '  const [x, y] = await Promise.all([use(a), use(b)]);',
      '  return x + y;',
      '});',
    ),
    errors: [suggest(reportAt('promiseCombinator', 5, 24), [])],
    output: null,
  },
  // @rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:suggest @QG-10 @DL-59
  {
    name: '[no-promise-all-in-op] `Promise.race` over `use` calls maps to core `race` (first to settle on both sides)',
    code: lines(
      "import { op, race } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const main = op()(async ({ use }) => {',
      '  const first = await Promise.race([use(a), use(b)]);',
      '  return [first, typeof race];',
      '});',
    ),
    errors: [
      suggest(reportAt('promiseCombinator', 5, 23), [
        {
          messageId: 'useCombinator',
          output: lines(
            "import { op, race } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'const b = op()(async () => 2);',
            'export const main = op()(async ({ use }) => {',
            '  const first = await use(race([a, b]));',
            '  return [first, typeof race];',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:suggest @QG-10 @DL-59
  {
    name: '[no-promise-all-in-op] `Promise.any` through `ctx.use` and `Promise.allSettled` with an aliased core import',
    code: lines(
      "import { any, allSettled as settleAll, op } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const main = op()(async (ctx) => {',
      '  const one = await Promise.any([ctx.use(a), ctx.use(b)]);',
      '  const all2 = await Promise.allSettled([ctx.use(a), ctx.use(b)]);',
      '  return [one, all2, typeof any, typeof settleAll];',
      '});',
    ),
    errors: [
      suggest(reportAt('promiseCombinator', 5, 21), [
        {
          messageId: 'useCombinator',
          output: lines(
            "import { any, allSettled as settleAll, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'const b = op()(async () => 2);',
            'export const main = op()(async (ctx) => {',
            '  const one = await ctx.use(any([a, b]));',
            '  const all2 = await Promise.allSettled([ctx.use(a), ctx.use(b)]);',
            '  return [one, all2, typeof any, typeof settleAll];',
            '});',
          ),
        },
      ]),
      suggest(reportAt('promiseCombinator', 6, 22), [
        {
          messageId: 'useCombinator',
          output: lines(
            "import { any, allSettled as settleAll, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'const b = op()(async () => 2);',
            'export const main = op()(async (ctx) => {',
            '  const one = await Promise.any([ctx.use(a), ctx.use(b)]);',
            '  const all2 = await ctx.use(settleAll([a, b]));',
            '  return [one, all2, typeof any, typeof settleAll];',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
  {
    name: '[no-promise-all-in-op] `Promise.race` over plain promises is reported without suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const main = op()(async ({ signal }) => {',
      '  const first = await Promise.race([',
      "    fetch('https://a.test', { signal }),",
      "    fetch('https://b.test', { signal }),",
      '  ]);',
      '  return first.status;',
      '});',
    ),
    errors: [suggest(reportAt('promiseCombinator', 3, 23), [])],
    output: null,
  },
  // @rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
  {
    name: '[no-promise-all-in-op] exceptional: a mixed array, a spread element or a mapped array get no suggestion',
    code: lines(
      "import { all, op } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'declare const list: ReturnType<typeof op>[];',
      'export const main = op()(async ({ use }) => {',
      '  void typeof all;',
      "  Promise.all([use(a), fetch('https://a.test')]);",
      '  Promise.all([...list.map((o) => use(o as never))]);',
      '  Promise.all(list.map((o) => use(o as never)));',
      '});',
    ),
    errors: [
      suggest(reportAt('promiseCombinator', 6, 3), []),
      suggest(reportAt('promiseCombinator', 7, 3), []),
      suggest(reportAt('promiseCombinator', 8, 3), []),
    ],
    output: null,
  },
  // @rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
  {
    name: '[no-promise-all-in-op] a combinator inside a nested callback of an op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare const jobs: readonly (() => Promise<number>)[];',
      'export const main = op()(async () => {',
      '  const run = async (): Promise<number[]> =>',
      '    Promise.all(jobs.map((job) => job()));',
      '  return run();',
      '});',
    ),
    errors: [suggest(reportAt('promiseCombinator', 5, 5), [])],
    output: null,
  },
  // @rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:suggest @QG-10 @DL-59
  {
    name: '[no-promise-all-in-op] same output in all hosts',
    code: lines(
      "import { all, op } from '@better-effect/core';",
      'const one = op()(async () => 1);',
      'const two = op()(async () => 2);',
      'export const sum = op()(async ({ use }) => {',
      '  const [p, q] = await Promise.all([use(one), use(two)]);',
      "  return p + q + (typeof all === 'function' ? 0 : 1);",
      '});',
    ),
    errors: [
      suggest(reportAt('promiseCombinator', 5, 24), [
        {
          messageId: 'useCombinator',
          output: lines(
            "import { all, op } from '@better-effect/core';",
            'const one = op()(async () => 1);',
            'const two = op()(async () => 2);',
            'export const sum = op()(async ({ use }) => {',
            '  const [p, q] = await use(all([one, two]));',
            "  return p + q + (typeof all === 'function' ? 0 : 1);",
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
];

runRuleCases(
  'no-promise-all-in-op',
  noPromiseAllInOpRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
