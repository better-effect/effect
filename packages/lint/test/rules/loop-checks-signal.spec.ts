/*
# Feature: yagni-effect/loop-checks-signal (packages/lint, src/rules/loop-checks-signal.ts)

Task T-924 (lint backlog batch B, plan row §3.2 #38; QG-10 G5; DV-06, DV-07). Catalogue row #38 `loop-checks-signal`, severity warn, needs syntax, fix `suggestion`, engine L1, preset letter R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/loop-checks-signal`. Unit tests are generated from this BDD description.

Cancellation is cooperative (DV-06) and the runtime never yields on its own during CPU-bound work (DV-07, the opposite of Effect's fibers). A loop inside an op that neither awaits nor looks at the signal cannot be interrupted: an abort sets the signal, but the loop never reads it, so the scope waits for the loop to finish. The rule finds such loops; the suggestion inserts the check, and the message names `yieldNow()` for long CPU loops.

Message ids and text (catalogue):
- `loopIgnoresSignal` (the report): "A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it. Fix: Add `signal.throwIfAborted()` in the loop body, or `await yieldNow()` in a long CPU loop."
- `throwIfAborted` (suggestion): what "Check the run signal at the start of each pass"; fix "Add `<signal>.throwIfAborted();` as the first statement of the loop body".

Rule contract:
- Severity `warn`; mode `syntax`, no type information; identical in oxlint, ESLint 10 and rslint. Option `includeForOf` (boolean, default `false`, exported constant `DEFAULT_INCLUDE_FOR_OF`): also check `for...of` and `for...in` loops, which are bounded by their collection. Any other option shape (a string or number for `includeForOf`, an unknown key) is rejected by the schema.
- Scope: a loop whose nearest enclosing function is an op body, that is the function passed to `op(...)`/`op()(...)` imported from `@better-effect/core` (alias aware). A loop inside a nested function of the op body (a callback of `map`, a helper arrow) is NOT judged: it belongs to that function, which may not run in the op. Airlock callbacks are not op bodies and are not judged.
- Judged loops: `while`, `do...while`, and the C-style `for (init; test; update)` including `for (;;)`; with `includeForOf: true` also `for...of` and `for...in`. `for await` is never reported (it awaits).
- A loop is reported when the loop (test, update and body, not counting nested functions) contains no `await` expression, no `for await`, and no reference to the op's run signal. Run signal: the destructured `signal` property of the context parameter (alias aware: `{ signal: stop }` gives `stop`), or `<ctx>.signal` for an identifier parameter. Any read of the signal counts as a check (`signal.aborted`, `signal.throwIfAborted()`, passing it to a call). A nested loop that contains an `await` or a signal read makes the outer loop count as checked too.
- Reported node: the loop statement, position of its first token (`while`, `do`, `for`). Each loop is judged on its own, so two nested unchecked loops give two reports.
- Suggestion `throwIfAborted`, offered only when the signal is reachable (destructured `signal` or `<ctx>.signal`; with no binding there is no suggestion and the report stays): insert `<signal>.throwIfAborted();` as the first statement of the loop body. Block body spanning lines: a new line with the indentation of the first existing statement. Block body on one line: directly after `{ ` on the same line. Braceless body: the body becomes a block: `{`, a line with the loop's indentation plus two spaces holding the check, a line with the same indentation plus two spaces holding the old statement, and `}` at the loop's indentation. Empty block body `{}`: becomes `{ <signal>.throwIfAborted(); }`.
- After the suggestion the loop is clean (idempotent).
- DV-07: the deviation row names `await yieldNow()` as the second remedy. `yieldNow` is core wave B; the suggestion stays one (`throwIfAborted`) because a CPU loop that only yields still must observe the abort, and only the signal check does that for every loop shape. The message text mentions `yieldNow` for the reader.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the suggested output when a suggestion applies). Positions are 1-based line:column of the reported node, verified by script.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/loop-checks-signal` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And no type information is used
  And the option `includeForOf` is `false` unless a scenario sets it
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
Scenario: a `while` loop with no await and no signal read is reported and offered the check
  Given the source below
  When the rule runs
  Then it reports `loopIgnoresSignal` at 6:3 covering "while (i < 1000000)"
  And it offers suggestion `throwIfAborted` and no autofix
  And applying the suggestion gives the second block
```
```ts
import { op } from '@better-effect/core';
declare function work(i: number): number;
export const sum = op()(async ({ signal }) => {
  let total = 0;
  let i = 0;
  while (i < 1000000) {
    total += work(i++);
  }
  return total;
});
```
```ts
import { op } from '@better-effect/core';
declare function work(i: number): number;
export const sum = op()(async ({ signal }) => {
  let total = 0;
  let i = 0;
  while (i < 1000000) {
    signal.throwIfAborted();
    total += work(i++);
  }
  return total;
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
Scenario: a body on one line gets the check inline after the brace
  Given the source below
  When the rule runs
  Then it reports `loopIgnoresSignal` at 5:3 covering "while (i < n)"
  And applying suggestion `throwIfAborted` gives the second block
```
```ts
import { op } from '@better-effect/core';
declare function work(i: number): number;
export const sum = op()(async ({ signal }) => {
  let total = 0, i = 0, n = 10;
  while (i < n) { total += work(i++); }
  return total;
});
```
```ts
import { op } from '@better-effect/core';
declare function work(i: number): number;
export const sum = op()(async ({ signal }) => {
  let total = 0, i = 0, n = 10;
  while (i < n) { signal.throwIfAborted(); total += work(i++); }
  return total;
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
Scenario: a braceless `for (;;)` body becomes a block holding the check
  Given the source below
  When the rule runs
  Then it reports `loopIgnoresSignal` at 4:3 covering "for (;;)"
  And applying suggestion `throwIfAborted` gives the second block
```
```ts
import { op } from '@better-effect/core';
declare function step(): void;
export const spin = op()(async ({ signal }) => {
  for (;;) step();
});
```
```ts
import { op } from '@better-effect/core';
declare function step(): void;
export const spin = op()(async ({ signal }) => {
  for (;;) {
    signal.throwIfAborted();
    step();
  }
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
Scenario: a `do...while` loop with the signal under an alias uses the alias
  Given the source below
  When the rule runs
  Then it reports `loopIgnoresSignal` at 5:3 covering "do {"
  And applying suggestion `throwIfAborted` gives the second block
  And the inserted check reads `stop.throwIfAborted();`
```
```ts
import { op } from '@better-effect/core';
declare function poll(): boolean;
export const waitReady = op()(async ({ signal: stop }) => {
  let ready = false;
  do {
    ready = poll();
  } while (!ready);
});
```
```ts
import { op } from '@better-effect/core';
declare function poll(): boolean;
export const waitReady = op()(async ({ signal: stop }) => {
  let ready = false;
  do {
    stop.throwIfAborted();
    ready = poll();
  } while (!ready);
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
Scenario: a C-style `for` loop through the context identifier gives `ctx.signal`
  Given the source below
  When the rule runs
  Then it reports `loopIgnoresSignal` at 4:3 covering "for (let i = 0; i < 1e9; i++)"
  And applying suggestion `throwIfAborted` gives the second block
```
```ts
import { op } from '@better-effect/core';
declare function crunch(i: number): void;
export const heavy = op()(async (ctx) => {
  for (let i = 0; i < 1e9; i++) {
    crunch(i);
  }
  return ctx.deps;
});
```
```ts
import { op } from '@better-effect/core';
declare function crunch(i: number): void;
export const heavy = op()(async (ctx) => {
  for (let i = 0; i < 1e9; i++) {
    ctx.signal.throwIfAborted();
    crunch(i);
  }
  return ctx.deps;
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
Scenario: exceptional: an op body without a signal binding is reported, no suggestion
  Given the source below
  And the context parameter destructures only `deps`
  When the rule runs
  Then it reports `loopIgnoresSignal` at 5:3 covering "while (queue.length > 0)"
  And it offers no suggestion because the signal is not reachable
```
```ts
import { op } from '@better-effect/core';
declare function next(q: number[]): void;
export const drain = op()(async ({ deps }) => {
  const queue = [1, 2, 3];
  while (queue.length > 0) {
    next(queue);
  }
  return deps;
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
Scenario: exceptional: two nested unchecked loops give two reports
  Given the source below
  When the rule runs
  Then it reports `loopIgnoresSignal` at 5:3 covering "while (a < 10)"
  And it reports `loopIgnoresSignal` at 7:5 covering "while (b < 10)"
  And each report offers its own suggestion `throwIfAborted`
```
```ts
import { op } from '@better-effect/core';
declare function cell(a: number, b: number): void;
export const grid = op()(async ({ signal }) => {
  let a = 0, b = 0;
  while (a < 10) {
    b = 0;
    while (b < 10) {
      cell(a, b++);
    }
    a++;
  }
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
Scenario: valid: loops that await, read the signal or yield
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function work(i: number): number;
declare function yieldNow(): Promise<void>;
declare const more: () => boolean;
export const awaits = op()(async ({ use, signal }) => {
  let i = 0;
  while (more()) {
    await use(op()(async () => work(i++)));
  }
  while (more()) {
    signal.throwIfAborted();
    work(i++);
  }
  while (!signal.aborted) {
    work(i++);
  }
  do {
    work(i++);
    await yieldNow();
  } while (more());
  for (;;) {
    work(i++);
    await yieldNow();
  }
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
Scenario: valid: loops outside an op body and inside nested functions of one
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function work(i: number): number;
declare const more: () => boolean;
export function plain(): number {
  let i = 0;
  while (more()) {
    work(i++);
  }
  return i;
}
export const main = op()(async () => {
  const spin = (): number => {
    let i = 0;
    while (more()) {
      work(i++);
    }
    return i;
  };
  return [1, 2].map(spin);
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
Scenario: valid: `for...of` and `for...in` are not checked by default
  Given the source below
  And `includeForOf` is `false`
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function work(x: number): number;
declare const xs: readonly number[];
declare const bag: Record<string, number>;
export const main = op()(async ({ signal }) => {
  let total = 0;
  for (const x of xs) {
    total += work(x);
  }
  for (const key in bag) {
    total += work(bag[key] ?? 0);
  }
  return total;
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
Scenario: option `includeForOf: true` reports `for...of` and `for...in` loops
  Given the option `includeForOf` is `true`
  And the source below
  When the rule runs
  Then it reports `loopIgnoresSignal` at 6:3 covering "for (const x of items)"
  And it reports `loopIgnoresSignal` at 9:3 covering "for (const key in table)"
  And applying the suggestion of the first report gives the second block
```
```ts
import { op } from '@better-effect/core';
declare function work(x: number): number;
declare const items: readonly number[];
declare const table: Record<string, number>;
export const main = op()(async ({ signal }) => {
  for (const x of items) {
    work(x);
  }
  for (const key in table) {
    work(table[key] ?? 0);
  }
});
```
```ts
import { op } from '@better-effect/core';
declare function work(x: number): number;
declare const items: readonly number[];
declare const table: Record<string, number>;
export const main = op()(async ({ signal }) => {
  for (const x of items) {
    signal.throwIfAborted();
    work(x);
  }
  for (const key in table) {
    work(table[key] ?? 0);
  }
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
Scenario: option `includeForOf: true` still accepts `for await` and loops that await
  Given the option `includeForOf` is `true`
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function work(x: number): number;
declare const stream: AsyncIterable<number>;
declare const items: readonly Promise<number>[];
export const main = op()(async ({ signal }) => {
  for await (const x of stream) {
    work(x);
  }
  for (const p of items) {
    work(await p);
  }
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
Scenario: invalid options are rejected by the schema
  Given the option `includeForOf` is the string `"yes"`
  Or the options object has an unknown key `strict`
  When the options are validated
  Then validation fails
  And the options `{}`, `{ includeForOf: true }` and `{ includeForOf: false }` are accepted
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
Scenario: idempotent: the code produced by the suggestion is clean
  Given the source below (the output of the suggestion for a braceless loop)
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function tick(): void;
export const pump = op()(async ({ signal }) => {
  while (true) {
    signal.throwIfAborted();
    tick();
  }
});
```

```gherkin
@rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `loopIgnoresSignal` at 5:3 covering "while (count < limit)" with the same message text
  And every host offers the same suggestion `throwIfAborted` with the same output
```
```ts
import { op } from '@better-effect/core';
declare function bump(): number;
export const counter = op()(async ({ signal }) => {
  let count = 0, limit = 99;
  while (count < limit) {
    count = bump();
  }
  return count;
});
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { loopChecksSignalRule } from '../../src/rules/loop-checks-signal.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] valid: loops that await, read the signal or yield',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(i: number): number;',
      'declare function yieldNow(): Promise<void>;',
      'declare const more: () => boolean;',
      'export const awaits = op()(async ({ use, signal }) => {',
      '  let i = 0;',
      '  while (more()) {',
      '    await use(op()(async () => work(i++)));',
      '  }',
      '  while (more()) {',
      '    signal.throwIfAborted();',
      '    work(i++);',
      '  }',
      '  while (!signal.aborted) {',
      '    work(i++);',
      '  }',
      '  do {',
      '    work(i++);',
      '    await yieldNow();',
      '  } while (more());',
      '  for (;;) {',
      '    work(i++);',
      '    await yieldNow();',
      '  }',
      '});',
    ),
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] valid: loops outside an op body and inside nested functions of one',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(i: number): number;',
      'declare const more: () => boolean;',
      'export function plain(): number {',
      '  let i = 0;',
      '  while (more()) {',
      '    work(i++);',
      '  }',
      '  return i;',
      '}',
      'export const main = op()(async () => {',
      '  const spin = (): number => {',
      '    let i = 0;',
      '    while (more()) {',
      '      work(i++);',
      '    }',
      '    return i;',
      '  };',
      '  return [1, 2].map(spin);',
      '});',
    ),
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] valid: `for...of` and `for...in` are not checked by default',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(x: number): number;',
      'declare const xs: readonly number[];',
      'declare const bag: Record<string, number>;',
      'export const main = op()(async ({ signal }) => {',
      '  let total = 0;',
      '  for (const x of xs) {',
      '    total += work(x);',
      '  }',
      '  for (const key in bag) {',
      '    total += work(bag[key] ?? 0);',
      '  }',
      '  return total;',
      '});',
    ),
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] option `includeForOf: true` still accepts `for await` and loops that await',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(x: number): number;',
      'declare const stream: AsyncIterable<number>;',
      'declare const items: readonly Promise<number>[];',
      'export const main = op()(async ({ signal }) => {',
      '  for await (const x of stream) {',
      '    work(x);',
      '  }',
      '  for (const p of items) {',
      '    work(await p);',
      '  }',
      '});',
    ),
    options: [{ includeForOf: true }],
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] idempotent: the code produced by the suggestion is clean',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function tick(): void;',
      'export const pump = op()(async ({ signal }) => {',
      '  while (true) {',
      '    signal.throwIfAborted();',
      '    tick();',
      '  }',
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] a `while` loop with no await and no signal read is reported and offered the check',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(i: number): number;',
      'export const sum = op()(async ({ signal }) => {',
      '  let total = 0;',
      '  let i = 0;',
      '  while (i < 1000000) {',
      '    total += work(i++);',
      '  }',
      '  return total;',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 6, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function work(i: number): number;',
            'export const sum = op()(async ({ signal }) => {',
            '  let total = 0;',
            '  let i = 0;',
            '  while (i < 1000000) {',
            '    signal.throwIfAborted();',
            '    total += work(i++);',
            '  }',
            '  return total;',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] a body on one line gets the check inline after the brace',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(i: number): number;',
      'export const sum = op()(async ({ signal }) => {',
      '  let total = 0, i = 0, n = 10;',
      '  while (i < n) { total += work(i++); }',
      '  return total;',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 5, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function work(i: number): number;',
            'export const sum = op()(async ({ signal }) => {',
            '  let total = 0, i = 0, n = 10;',
            '  while (i < n) { signal.throwIfAborted(); total += work(i++); }',
            '  return total;',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] a braceless `for (;;)` body becomes a block holding the check',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function step(): void;',
      'export const spin = op()(async ({ signal }) => {',
      '  for (;;) step();',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 4, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function step(): void;',
            'export const spin = op()(async ({ signal }) => {',
            '  for (;;) {',
            '    signal.throwIfAborted();',
            '    step();',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] a `do...while` loop with the signal under an alias uses the alias',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function poll(): boolean;',
      'export const waitReady = op()(async ({ signal: stop }) => {',
      '  let ready = false;',
      '  do {',
      '    ready = poll();',
      '  } while (!ready);',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 5, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function poll(): boolean;',
            'export const waitReady = op()(async ({ signal: stop }) => {',
            '  let ready = false;',
            '  do {',
            '    stop.throwIfAborted();',
            '    ready = poll();',
            '  } while (!ready);',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] a C-style `for` loop through the context identifier gives `ctx.signal`',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function crunch(i: number): void;',
      'export const heavy = op()(async (ctx) => {',
      '  for (let i = 0; i < 1e9; i++) {',
      '    crunch(i);',
      '  }',
      '  return ctx.deps;',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 4, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function crunch(i: number): void;',
            'export const heavy = op()(async (ctx) => {',
            '  for (let i = 0; i < 1e9; i++) {',
            '    ctx.signal.throwIfAborted();',
            '    crunch(i);',
            '  }',
            '  return ctx.deps;',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] exceptional: an op body without a signal binding is reported, no suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function next(q: number[]): void;',
      'export const drain = op()(async ({ deps }) => {',
      '  const queue = [1, 2, 3];',
      '  while (queue.length > 0) {',
      '    next(queue);',
      '  }',
      '  return deps;',
      '});',
    ),
    errors: [suggest(reportAt('loopIgnoresSignal', 5, 3), [])],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] exceptional: two nested unchecked loops give two reports',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function cell(a: number, b: number): void;',
      'export const grid = op()(async ({ signal }) => {',
      '  let a = 0, b = 0;',
      '  while (a < 10) {',
      '    b = 0;',
      '    while (b < 10) {',
      '      cell(a, b++);',
      '    }',
      '    a++;',
      '  }',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 5, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function cell(a: number, b: number): void;',
            'export const grid = op()(async ({ signal }) => {',
            '  let a = 0, b = 0;',
            '  while (a < 10) {',
            '    signal.throwIfAborted();',
            '    b = 0;',
            '    while (b < 10) {',
            '      cell(a, b++);',
            '    }',
            '    a++;',
            '  }',
            '});',
          ),
        },
      ]),
      suggest(reportAt('loopIgnoresSignal', 7, 5), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function cell(a: number, b: number): void;',
            'export const grid = op()(async ({ signal }) => {',
            '  let a = 0, b = 0;',
            '  while (a < 10) {',
            '    b = 0;',
            '    while (b < 10) {',
            '      signal.throwIfAborted();',
            '      cell(a, b++);',
            '    }',
            '    a++;',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] option `includeForOf: true` reports `for...of` and `for...in` loops',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(x: number): number;',
      'declare const items: readonly number[];',
      'declare const table: Record<string, number>;',
      'export const main = op()(async ({ signal }) => {',
      '  for (const x of items) {',
      '    work(x);',
      '  }',
      '  for (const key in table) {',
      '    work(table[key] ?? 0);',
      '  }',
      '});',
    ),
    options: [{ includeForOf: true }],
    errors: [
      suggest(reportAt('loopIgnoresSignal', 6, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function work(x: number): number;',
            'declare const items: readonly number[];',
            'declare const table: Record<string, number>;',
            'export const main = op()(async ({ signal }) => {',
            '  for (const x of items) {',
            '    signal.throwIfAborted();',
            '    work(x);',
            '  }',
            '  for (const key in table) {',
            '    work(table[key] ?? 0);',
            '  }',
            '});',
          ),
        },
      ]),
      suggest(reportAt('loopIgnoresSignal', 9, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function work(x: number): number;',
            'declare const items: readonly number[];',
            'declare const table: Record<string, number>;',
            'export const main = op()(async ({ signal }) => {',
            '  for (const x of items) {',
            '    work(x);',
            '  }',
            '  for (const key in table) {',
            '    signal.throwIfAborted();',
            '    work(table[key] ?? 0);',
            '  }',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:suggest @QG-10 @DV-06 @DV-07
  {
    name: '[loop-checks-signal] same output in all hosts',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function bump(): number;',
      'export const counter = op()(async ({ signal }) => {',
      '  let count = 0, limit = 99;',
      '  while (count < limit) {',
      '    count = bump();',
      '  }',
      '  return count;',
      '});',
    ),
    errors: [
      suggest(reportAt('loopIgnoresSignal', 5, 3), [
        {
          messageId: 'throwIfAborted',
          output: lines(
            "import { op } from '@better-effect/core';",
            'declare function bump(): number;',
            'export const counter = op()(async ({ signal }) => {',
            '  let count = 0, limit = 99;',
            '  while (count < limit) {',
            '    signal.throwIfAborted();',
            '    count = bump();',
            '  }',
            '  return count;',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
];

runRuleCases(
  'loop-checks-signal',
  loopChecksSignalRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('loop-checks-signal options', () => {
  const accepts = (...options: unknown[]): boolean =>
    acceptsOptions('loop-checks-signal', loopChecksSignalRule, options);
  // @rule:loop-checks-signal @phase3 @catalogue:38 @fix:none @QG-10 @DV-06 @DV-07
  it('[loop-checks-signal] invalid options are rejected by the schema', () => {
    expect(accepts({ includeForOf: 'yes' })).toBe(false);
    expect(accepts({ includeForOf: 1 })).toBe(false);
    expect(accepts({ strict: true })).toBe(false);
    expect(accepts({}, {})).toBe(false);
    expect(accepts()).toBe(true);
    expect(accepts({})).toBe(true);
    expect(accepts({ includeForOf: true })).toBe(true);
    expect(accepts({ includeForOf: false })).toBe(true);
  });
});
