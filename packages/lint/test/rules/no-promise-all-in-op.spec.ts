/*
# Feature: yagni-effect/no-promise-all-in-op (packages/lint, src/rules/no-promise-all-in-op.ts)

Task T-918 (lint backlog batch B, plan row §3.1 #13, was `no-promise-all-of-ops`; QG-10 G5; S-core-37, S-core-39, S-core-42; DL-59). Catalogue row #13 `no-promise-all-in-op`, severity warn, needs syntax-subset, fix `suggestion`, engine L1, preset letter R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/no-promise-all-in-op`. Unit tests are generated from this BDD description.

Inside an op, `Promise.all`, `Promise.allSettled`, `Promise.race` and `Promise.any` leave the losing children running after the winner is known, and hand back raw rejections instead of typed failures. The core combinators `all`, `allSettled`, `race` and `any`, run through `use`, abort the losers, wait for their cleanup and keep failures typed. Core `race` is the first to settle and `any` the first to succeed (DL-59, DV-11), the same meanings as the `Promise` pair, so the swap does not change which result wins.

Message ids and text (catalogue):
- `promiseCombinator` (the report): "`Promise.all`, `allSettled`, `race` or `any` inside an op leaves losers running and loses typed failures. Fix: Use `await use(all([...]))` (or `allSettled`, `race`, `any`)."
- `useCombinator` (suggestion): what "Run the ops through the core combinator instead of the `Promise` one"; fix "Replace the call with `use(<combinator>([...]))` of the matching core combinator".

Rule contract:
- Severity `warn`; no options; mode `syntax-subset` (syntax only; it recognises ops by the `use` member of the op context, so a promise-returning call that is not a `use` is still reported but never fixed). Identical in oxlint, ESLint 10 and rslint.
- Scope: anywhere inside an op body, that is the function passed to `op(...)`/`op()(...)` imported from `@better-effect/core` (alias aware), including nested functions, except inside the callback of an `airlock(...)(callback)` call (promise land, not an op body) and code outside any op body.
- Reported node: the call expression `Promise.<name>(...)` (position of `Promise`), for `<name>` in `all`, `allSettled`, `race`, `any`. `Promise` must be the global: a local binding named `Promise` (parameter, variable, import) is not judged. `Promise.resolve`, `Promise.reject`, `Promise.withResolvers` and computed access (`Promise['all']`) are not judged.
- Suggestion `useCombinator` only when ALL of these hold: the single argument is an array literal with at least one element and no spread or hole; every element is a call of the op context `use` (destructured `use` or `<ctx>.use`) with exactly one argument that is not a spread; and the matching core combinator (`all`, `allSettled`, `race`, `any`) is already imported from `@better-effect/core` as a value (the suggestion uses the local, possibly aliased, name; the rule never edits imports). The fix replaces the whole `Promise.<name>([use(a), use(b)])` call with `use(<local>([a, b]))`, keeping a leading `await` and everything else untouched. Else: report without suggestion.
- Caveat recorded in the catalogue text for `allSettled`: core `allSettled` returns `Result` values, `Promise.allSettled` returns status records, so code that reads `status`/`value` has to be adapted after the swap (the suggestion is an editor suggestion, never an autofix).
- Idempotent: after the suggestion nothing is reported.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the suggested output when a suggestion applies). Positions are 1-based line:column of the reported node, verified by script. `all`, `allSettled`, `race`, `any`, `op` and `airlock` are in `@better-effect/core` wave A.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-promise-all-in-op` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And no type information is used
```

```gherkin
@rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:suggest @QG-10 @DL-59
Scenario: `Promise.all` over `use` calls is reported and the core `all` is suggested
  Given the source below
  And `all` is imported from `@better-effect/core`
  When the rule runs
  Then it reports `promiseCombinator` at 5:24 covering "Promise.all("
  And it offers suggestion `useCombinator` and no autofix
  And applying the suggestion gives the second block
```
```ts
import { all, op } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const main = op()(async ({ use }) => {
  const [x, y] = await Promise.all([use(a), use(b)]);
  return x + y + (typeof all);
});
```
```ts
import { all, op } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const main = op()(async ({ use }) => {
  const [x, y] = await use(all([a, b]));
  return x + y + (typeof all);
});
```

```gherkin
@rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
Scenario: the same code without the core `all` imported is reported without suggestion
  Given the source below
  When the rule runs
  Then it reports `promiseCombinator` at 5:24 covering "Promise.all("
  And it offers no suggestion because the rule never edits imports
```
```ts
import { op } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const main = op()(async ({ use }) => {
  const [x, y] = await Promise.all([use(a), use(b)]);
  return x + y;
});
```

```gherkin
@rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:suggest @QG-10 @DL-59
Scenario: `Promise.race` over `use` calls maps to core `race` (first to settle on both sides)
  Given the source below
  And `race` is imported from `@better-effect/core`
  When the rule runs
  Then it reports `promiseCombinator` at 5:23 covering "Promise.race("
  And applying suggestion `useCombinator` gives the second block
```
```ts
import { op, race } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const main = op()(async ({ use }) => {
  const first = await Promise.race([use(a), use(b)]);
  return [first, typeof race];
});
```
```ts
import { op, race } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const main = op()(async ({ use }) => {
  const first = await use(race([a, b]));
  return [first, typeof race];
});
```

```gherkin
@rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:suggest @QG-10 @DL-59
Scenario: `Promise.any` through `ctx.use` and `Promise.allSettled` with an aliased core import
  Given the source below
  And `any` and `allSettled as settleAll` are imported from `@better-effect/core`
  When the rule runs
  Then it reports `promiseCombinator` at 5:21 covering "Promise.any("
  And it reports `promiseCombinator` at 6:22 covering "Promise.allSettled("
  And applying the suggestion of the first report gives `ctx.use(any([a, b]))`
  And applying the suggestion of the second report gives `ctx.use(settleAll([a, b]))`
```
```ts
import { any, allSettled as settleAll, op } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const main = op()(async (ctx) => {
  const one = await Promise.any([ctx.use(a), ctx.use(b)]);
  const all2 = await Promise.allSettled([ctx.use(a), ctx.use(b)]);
  return [one, all2, typeof any, typeof settleAll];
});
```
```ts
import { any, allSettled as settleAll, op } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const main = op()(async (ctx) => {
  const one = await ctx.use(any([a, b]));
  const all2 = await Promise.allSettled([ctx.use(a), ctx.use(b)]);
  return [one, all2, typeof any, typeof settleAll];
});
```

```gherkin
@rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
Scenario: `Promise.race` over plain promises is reported without suggestion
  Given the source below
  When the rule runs
  Then it reports `promiseCombinator` at 3:23 covering "Promise.race("
  And it offers no suggestion because the elements are not `use` calls
```
```ts
import { op } from '@better-effect/core';
export const main = op()(async ({ signal }) => {
  const first = await Promise.race([
    fetch('https://a.test', { signal }),
    fetch('https://b.test', { signal }),
  ]);
  return first.status;
});
```

```gherkin
@rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
Scenario: exceptional: a mixed array, a spread element or a mapped array get no suggestion
  Given the source below
  And `all` is imported from `@better-effect/core`
  When the rule runs
  Then it reports `promiseCombinator` at 6:3 covering "Promise.all([use(a), fetch("
  And it reports `promiseCombinator` at 7:3 covering "Promise.all([...list"
  And it reports `promiseCombinator` at 8:3 covering "Promise.all(list.map"
  And none of the three has a suggestion
```
```ts
import { all, op } from '@better-effect/core';
const a = op()(async () => 1);
declare const list: ReturnType<typeof op>[];
export const main = op()(async ({ use }) => {
  void typeof all;
  Promise.all([use(a), fetch('https://a.test')]);
  Promise.all([...list.map((o) => use(o as never))]);
  Promise.all(list.map((o) => use(o as never)));
});
```

```gherkin
@rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
Scenario: a combinator inside a nested callback of an op body is reported
  Given the source below
  When the rule runs
  Then it reports `promiseCombinator` at 5:5 covering "Promise.all("
```
```ts
import { op } from '@better-effect/core';
declare const jobs: readonly (() => Promise<number>)[];
export const main = op()(async () => {
  const run = async (): Promise<number[]> =>
    Promise.all(jobs.map((job) => job()));
  return run();
});
```

```gherkin
@rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
Scenario: valid: the combinators outside an op body, and other `Promise` statics inside one
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare const jobs: readonly (() => Promise<number>)[];
export async function plain(): Promise<number[]> {
  return Promise.all(jobs.map((job) => job()));
}
export const main = op()(async () => {
  const ready = await Promise.resolve(1);
  const none = Promise.reject(new Error('x')).catch(() => 0);
  return [ready, await none];
});
```

```gherkin
@rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
Scenario: valid: a local binding named `Promise` is not the global
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
import { Promise } from './own-promise.ts';
export const main = op()(async () => {
  return Promise.all([1, 2]);
});
export const other = op()(async () => {
  const Promise = { all: (xs: number[]) => xs };
  return Promise.all([3]);
});
```

```gherkin
@rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:none @QG-10 @DL-59
Scenario: valid: an airlock callback is promise land, not an op body
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { airlock } from '@better-effect/core';
declare function classify(e: unknown): never;
export const loadBoth = airlock({ classify })(async (signal) => {
  const [a, b] = await Promise.all([
    fetch('https://a.test', { signal }),
    fetch('https://b.test', { signal }),
  ]);
  return [a.status, b.status];
});
```

```gherkin
@rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:suggest @QG-10 @DL-59
Scenario: idempotent: the code produced by the suggestion is clean
  Given the source below (the output of the suggestion for a `use` array)
  When the rule runs
  Then it reports nothing
```
```ts
import { all, op } from '@better-effect/core';
const left = op()(async () => 'l');
const right = op()(async () => 'r');
export const pair = op()(async ({ use }) => {
  const [l, r] = await use(all([left, right]));
  return l + r;
});
```

```gherkin
@rule:no-promise-all-in-op @phase3 @catalogue:13 @fix:suggest @QG-10 @DL-59
Scenario: same output in all hosts
  Given the source below
  And `all` is imported from `@better-effect/core`
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `promiseCombinator` at 5:24 covering "Promise.all(" with the same message text
  And every host offers the same suggestion `useCombinator` with the same output
```
```ts
import { all, op } from '@better-effect/core';
const one = op()(async () => 1);
const two = op()(async () => 2);
export const sum = op()(async ({ use }) => {
  const [p, q] = await Promise.all([use(one), use(two)]);
  return p + q + (typeof all === 'function' ? 0 : 1);
});
```

Unit tests are generated from this BDD description.
*/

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
