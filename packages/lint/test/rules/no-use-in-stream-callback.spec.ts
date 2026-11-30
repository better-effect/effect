/*
# Feature: yagni-effect/no-use-in-stream-callback (packages/lint, src/rules/no-use-in-stream-callback.ts)

Task T-976 (lint backlog batch E, REPLAN-lint-backlog-2026-11-30). Catalogue row: #25 `no-use-in-stream-callback` (QG-10 G3; S-stream-15, S-stream-29, BP-03 of stream), severity warn, needs syntax, fix `fix`, engine L1, letter R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/no-use-in-stream-callback`. Unit tests are generated from this BDD description.

The stream helpers `forEach(src, f)` and `mapOp(src, f)` accept a callback that RETURNS an op: the stream then runs it per element with the element's own signal and puts its failures into the type of the terminal op. Calling `use(...)` inside the callback runs the op against the enclosing op body instead: the element is tied to that body and loses the per-element signal. The fix returns the op itself.

Message id and text ("what is wrong. Fix: how"):
- `useInStreamCallback`: "`use(...)` inside a stream element callback ties the element to the body and loses the per-element signal. Fix: return the op instead of calling `use`." Reported on the `use(...)` call expression (not on a surrounding `await`). Fix `fix`.

Rule contract:
- Judged calls: `forEach(src, cb, ...)` and `mapOp(src, cb, ...)` where the callee is a named import (also renamed, `forEach as each`) of `forEach` or `mapOp` from `@better-effect/stream`. The second argument `cb` is judged when it is an arrow function or a function expression. A callback given as an identifier, a call result or a method is not judged. `[1, 2].forEach(...)`, a member call, or a `forEach` from another module is not judged. Dormant until `@better-effect/stream` ships (matched by import name, precedent T-805).
- Recognised `use`: the identifier `use` when its binding is (a) a named import `use` from `@better-effect/core`, or (b) a destructured property `use` of the first parameter of the body function of an `op()(...)` call imported from `@better-effect/core` (`async ({ use }) => ...`). A different `use` (a local function, another library) is not judged.
- Judged shapes of the callback body, after stripping parentheses:
  1. an expression body `use(E)` or `await use(E)`;
  2. a block body that consists of exactly one statement `return use(E);` or `return await use(E);`.
  Any other shape is NOT judged when `use` sits deeper (`(x) => [use(save(x))]`, `(x) => map(use(a))`); a block body with other statements around the `return` is judged and reported WITHOUT fix (the other statements may depend on the awaited result).
- Autofix, only for the two fixable shapes above and only when `use` has exactly one argument `E` (a call with another argument count is reported without fix): the call `use(E)` (together with a leading `await` when present) is replaced by the text of `E`, keeping the shape of the callback (an expression body stays an expression body, a block body keeps its `return`). The keyword `async` of the callback is removed when, after the edit, no `await` is left inside the callback; when `E` itself contains an `await`, `async` stays. If `E` is an object literal in an expression body, it is wrapped in parentheses.
- Idempotent: the fixed callback no longer calls `use`. The harness adds the second-pass case for every fix output.
- Syntax only; `@typed` does not apply. Same output in oxlint, ESLint 10 and rslint.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the fixed output when a fix applies). Positions are 1-based line:column of the reported `use(...)` call. Sources carry their own import lines.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-use-in-stream-callback` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And the rule has no options
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:auto @QG-10 @S-stream-15
Scenario: `forEach(src, (x) => use(save(x)))` is fixed to return the op
  Given the source below
  When the rule runs
  Then it reports `useInStreamCallback` at 6:40 covering "use(save(x))"
  And applying the fix gives the second block
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
export const all = forEach(src, (x) => use(save(x)));
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
export const all = forEach(src, (x) => save(x));
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:auto @QG-10 @S-stream-29
Scenario: `mapOp` with an async callback and `await use(...)` loses `async` and `await`
  Given the source below
  When the rule runs
  Then it reports `useInStreamCallback` at 6:51 covering "use(enrich(x))"
  And applying the fix gives the second block
  And `async` is dropped because no `await` is left
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { mapOp } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function enrich(x: number): Op<string>;
export const rows = mapOp(src, async (x) => await use(enrich(x)));
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { mapOp } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function enrich(x: number): Op<string>;
export const rows = mapOp(src, (x) => enrich(x));
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:auto @QG-10 @S-stream-15
Scenario: `async` stays when the op expression itself awaits
  Given the source below
  When the rule runs
  Then it reports `useInStreamCallback` at 7:53 covering "use(save(await prepare(x)))"
  And applying the fix gives the second block
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function prepare(x: number): Promise<number>;
declare function save(x: number): Op<void>;
export const all2 = forEach(src, async (x) => await use(save(await prepare(x))));
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function prepare(x: number): Promise<number>;
declare function save(x: number): Op<void>;
export const all2 = forEach(src, async (x) => save(await prepare(x)));
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:auto @QG-10 @S-stream-15
Scenario: a block body with a single `return await use(...)` keeps its block
  Given the source below
  When the rule runs
  Then it reports `useInStreamCallback` at 7:16 covering "use(save(x))"
  And applying the fix gives the second block
  And `async` is dropped, the block and the `return` stay
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
export const all3 = forEach(src, async (x) => {
  return await use(save(x));
});
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
export const all3 = forEach(src, (x) => {
  return save(x);
});
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:auto @QG-10 @S-stream-15
Scenario: a function expression with a single `return use(...)` is fixed
  Given the source below
  When the rule runs
  Then it reports `useInStreamCallback` at 7:10 covering "use(save(x))"
  And applying the fix gives the second block
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
export const all4 = forEach(src, function (x) {
  return use(save(x));
});
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
export const all4 = forEach(src, function (x) {
  return save(x);
});
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:auto @QG-10 @S-stream-15
Scenario: the `use` of an op context is recognised and the options argument of `mapOp` is kept
  Given the source below
  When the rule runs
  Then it reports `useInStreamCallback` at 7:38 covering "use(save(x))"
  And the outer `use(...)` that runs the whole stream op is not reported
  And applying the fix gives the second block
```
```ts
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { mapOp } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
export const main = op()(async ({ use }) => {
  return await use(mapOp(src, (x) => use(save(x)), { concurrency: 4 }));
});
```
```ts
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { mapOp } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
export const main = op()(async ({ use }) => {
  return await use(mapOp(src, (x) => save(x), { concurrency: 4 }));
});
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:auto @QG-10 @S-stream-15
Scenario: a renamed import of `forEach` is recognised
  Given the source below
  When the rule runs
  Then it reports `useInStreamCallback` at 6:38 covering "use(save(x))"
  And applying the fix gives the second block
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach as each } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
export const all5 = each(src, (x) => use(save(x)));
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach as each } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
export const all5 = each(src, (x) => save(x));
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:auto @QG-10 @S-stream-15
Scenario: an object-literal op expression is wrapped in parentheses in an expression body
  Given the source below
  When the rule runs
  Then it reports `useInStreamCallback` at 5:40 covering "use({ run: build })"
  And applying the fix gives the second block
```
```ts
import { use } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare const build: () => Promise<number>;
export const all6 = forEach(src, () => use({ run: build }));
```
```ts
import { use } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare const build: () => Promise<number>;
export const all6 = forEach(src, () => ({ run: build }));
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:none @QG-10 @S-stream-15
Scenario: a block body with other statements is reported without a fix
  Given the source below
  When the rule runs
  Then it reports `useInStreamCallback` at 8:16 covering "use(save(x))"
  And it offers no fix and no suggestion
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
export const all7 = forEach(src, async (x) => {
  console.log('saving', x);
  return await use(save(x));
});
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:none @QG-10 @S-stream-15
Scenario: valid, the callback returns the op
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { Op } from '@better-effect/core';
import { forEach, mapOp } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
declare function enrich(x: number): Op<string>;
export const a9 = forEach(src, (x) => save(x));
export const b9 = mapOp(src, async (x) => enrich(x));
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:none @QG-10
Scenario: valid, `forEach` of an array or of another module is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { use } from '@better-effect/core';
import { forEach } from 'rxjs-like-lib';
declare const list: number[];
declare const src: Iterable<number>;
list.forEach((x) => use(x as never));
forEach(src, (x) => use(x as never));
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:none @QG-10
Scenario: valid, a `use` that is not the core `use` is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
const use = (value: number): number => value + 1;
export const a10 = forEach(src, (x) => use(x));
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:none @QG-10
Scenario: exceptional, a callback held in an identifier and a `use` nested deeper are not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<number>;
declare function save(x: number): Op<void>;
const handler = (x: number) => use(save(x));
export const a11 = forEach(src, handler);
export const b11 = forEach(src, (x) => [use(save(x))]);
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:none @QG-10 @S-stream-15
Scenario: valid, a callback that already returns the op in block form is stable
  Given the source below
  When the rule runs
  Then it reports nothing
  And running the fix of the scenarios above a second time on any output changes nothing
```
```ts
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const src: AsyncIterable<string>;
declare function archive(x: string): Op<void>;
export const all12 = forEach(src, (x) => {
  return archive(x);
});
```

```gherkin
@rule:no-use-in-stream-callback @phase3 @catalogue:25 @fix:auto @QG-10 @S-stream-15
Scenario: same output in all hosts
  Given a source that differs from the earlier scenarios
  When the rule runs with --fix in oxlint, ESLint 10 and rslint
  Then every host reports `useInStreamCallback` at 6:45 covering "use(publish(item))" with the same message text
  And every host produces the same output, the second block
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const feed: AsyncIterable<string>;
declare function publish(item: string): Op<void>;
export const pump = forEach(feed, (item) => use(publish(item)));
```
```ts
import { use } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { forEach } from '@better-effect/stream';
declare const feed: AsyncIterable<string>;
declare function publish(item: string): Op<void>;
export const pump = forEach(feed, (item) => publish(item));
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUseInStreamCallbackRule } from '../../src/rules/no-use-in-stream-callback.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'no-use-in-stream-callback';
const lines = (...rows: string[]): string => rows.join('\n');

/** One expected report; `covering` is the text the feature says the report starts at. */
interface Hit {
  readonly report: ExpectedReport;
  readonly covering: string;
}

interface HitSuggestion {
  readonly messageId: string;
  readonly output: string;
  readonly data?: Record<string, unknown>;
}

function at(
  messageId: string,
  line: number,
  column: number,
  covering: string,
  data?: Record<string, unknown>,
  suggestion?: HitSuggestion,
): Hit {
  return {
    covering,
    report: {
      messageId,
      line,
      column,
      ...(data === undefined ? {} : { data }),
      ...(suggestion === undefined ? {} : { suggestions: [suggestion] }),
    },
  };
}

function invalid1(
  title: string,
  code: string,
  hits: readonly Hit[],
  output: string | null,
  extra: { options?: unknown[]; filename?: string } = {},
): InvalidCase {
  const rows = code.split('\n');
  for (const hit of hits) {
    const { line, column } = hit.report;
    const row = rows[(line ?? 1) - 1] ?? '';
    if (!row.startsWith(hit.covering, (column ?? 1) - 1))
      throw new Error(
        `bad position ${String(line)}:${String(column)} "${hit.covering}" in ${title}`,
      );
  }
  return {
    name: `[${NAME}] ${title}`,
    code,
    errors: hits.map((hit) => hit.report),
    output,
    ...(extra.options === undefined ? {} : { options: extra.options }),
    ...(extra.filename === undefined ? {} : { filename: extra.filename }),
  };
}

const valid: ValidCase[] = [
  {
    name: '[no-use-in-stream-callback] valid, the callback returns the op',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "import { forEach, mapOp } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'declare function enrich(x: number): Op<string>;',
      'export const a9 = forEach(src, (x) => save(x));',
      'export const b9 = mapOp(src, async (x) => enrich(x));',
    ),
  },
  {
    name: '[no-use-in-stream-callback] valid, `forEach` of an array or of another module is not judged',
    code: lines(
      "import { use } from '@better-effect/core';",
      "import { forEach } from 'rxjs-like-lib';",
      'declare const list: number[];',
      'declare const src: Iterable<number>;',
      'list.forEach((x) => use(x as never));',
      'forEach(src, (x) => use(x as never));',
    ),
  },
  {
    name: '[no-use-in-stream-callback] valid, a `use` that is not the core `use` is not judged',
    code: lines(
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'const use = (value: number): number => value + 1;',
      'export const a10 = forEach(src, (x) => use(x));',
    ),
  },
  {
    name: '[no-use-in-stream-callback] exceptional, a callback held in an identifier and a `use` nested deeper are not judged',
    code: lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'const handler = (x: number) => use(save(x));',
      'export const a11 = forEach(src, handler);',
      'export const b11 = forEach(src, (x) => [use(save(x))]);',
    ),
  },
  {
    name: '[no-use-in-stream-callback] valid, a callback that already returns the op in block form is stable',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<string>;',
      'declare function archive(x: string): Op<void>;',
      'export const all12 = forEach(src, (x) => {',
      '  return archive(x);',
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    '`forEach(src, (x) => use(save(x)))` is fixed to return the op',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all = forEach(src, (x) => use(save(x)));',
    ),
    [at('useInStreamCallback', 6, 40, 'use(save(x))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all = forEach(src, (x) => save(x));',
    ),
    {},
  ),
  invalid1(
    '`mapOp` with an async callback and `await use(...)` loses `async` and `await`',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { mapOp } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function enrich(x: number): Op<string>;',
      'export const rows = mapOp(src, async (x) => await use(enrich(x)));',
    ),
    [at('useInStreamCallback', 6, 51, 'use(enrich(x))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { mapOp } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function enrich(x: number): Op<string>;',
      'export const rows = mapOp(src, (x) => enrich(x));',
    ),
    {},
  ),
  invalid1(
    '`async` stays when the op expression itself awaits',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function prepare(x: number): Promise<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all2 = forEach(src, async (x) => await use(save(await prepare(x))));',
    ),
    [at('useInStreamCallback', 7, 53, 'use(save(await prepare(x)))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function prepare(x: number): Promise<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all2 = forEach(src, async (x) => save(await prepare(x)));',
    ),
    {},
  ),
  invalid1(
    'a block body with a single `return await use(...)` keeps its block',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all3 = forEach(src, async (x) => {',
      '  return await use(save(x));',
      '});',
    ),
    [at('useInStreamCallback', 7, 16, 'use(save(x))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all3 = forEach(src, (x) => {',
      '  return save(x);',
      '});',
    ),
    {},
  ),
  invalid1(
    'a function expression with a single `return use(...)` is fixed',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all4 = forEach(src, function (x) {',
      '  return use(save(x));',
      '});',
    ),
    [at('useInStreamCallback', 7, 10, 'use(save(x))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all4 = forEach(src, function (x) {',
      '  return save(x);',
      '});',
    ),
    {},
  ),
  invalid1(
    'the `use` of an op context is recognised and the options argument of `mapOp` is kept',
    lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { mapOp } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const main = op()(async ({ use }) => {',
      '  return await use(mapOp(src, (x) => use(save(x)), { concurrency: 4 }));',
      '});',
    ),
    [at('useInStreamCallback', 7, 38, 'use(save(x))', undefined)],
    lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { mapOp } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const main = op()(async ({ use }) => {',
      '  return await use(mapOp(src, (x) => save(x), { concurrency: 4 }));',
      '});',
    ),
    {},
  ),
  invalid1(
    'a renamed import of `forEach` is recognised',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach as each } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all5 = each(src, (x) => use(save(x)));',
    ),
    [at('useInStreamCallback', 6, 38, 'use(save(x))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach as each } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all5 = each(src, (x) => save(x));',
    ),
    {},
  ),
  invalid1(
    'an object-literal op expression is wrapped in parentheses in an expression body',
    lines(
      "import { use } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare const build: () => Promise<number>;',
      'export const all6 = forEach(src, () => use({ run: build }));',
    ),
    [at('useInStreamCallback', 5, 40, 'use({ run: build })', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare const build: () => Promise<number>;',
      'export const all6 = forEach(src, () => ({ run: build }));',
    ),
    {},
  ),
  invalid1(
    'a block body with other statements is reported without a fix',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const src: AsyncIterable<number>;',
      'declare function save(x: number): Op<void>;',
      'export const all7 = forEach(src, async (x) => {',
      "  console.log('saving', x);",
      '  return await use(save(x));',
      '});',
    ),
    [at('useInStreamCallback', 8, 16, 'use(save(x))', undefined)],
    null,
    {},
  ),
  invalid1(
    'same output in all hosts',
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const feed: AsyncIterable<string>;',
      'declare function publish(item: string): Op<void>;',
      'export const pump = forEach(feed, (item) => use(publish(item)));',
    ),
    [at('useInStreamCallback', 6, 45, 'use(publish(item))', undefined)],
    lines(
      "import { use } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'declare const feed: AsyncIterable<string>;',
      'declare function publish(item: string): Op<void>;',
      'export const pump = forEach(feed, (item) => publish(item));',
    ),
    {},
  ),
];

runRuleCases(NAME, noUseInStreamCallbackRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-use-in-stream-callback options', () => {
  it('[no-use-in-stream-callback] the rule has no options: none is accepted, any object is rejected', () => {
    expect(acceptsOptions(NAME, noUseInStreamCallbackRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noUseInStreamCallbackRule, [{ unknown: true }])).toBe(false);
  });
});
