/*
# Feature: yagni-effect/no-floating-op (packages/lint, src/rules/no-floating-op.ts)

Task T-791 (phase 3 re-plan, REPLAN §3.3 row 1; rewrites the earlier typed-only feature). Catalogue row: #1 `no-floating-op` (QG-10 G1, DL-15; CC-18 table), severity error, needs syntax-subset (the syntactic part works everywhere, a typed part only adds reports), fix `fix`, letter R. Rule name in configs: `@better-effect/no-floating-op` (until PT-01 the prefix is `yagni-effect/`). Unit tests are generated from this BDD description.

An op is a lazy value: building it runs nothing, and `use`, `settle` and `run` give back values that carry the failure. A statement that drops them loses the failure, or never runs the op (core: `op`, `run`, `settle`, `use` on the op context). The rule finds those dropped results; the fix puts `await` in front.

Message ids and text (catalogue, one text for both ids): "The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost. Fix: put `await` (or `return`) in front of it."
- `floatingCall`: an expression statement (or `void <call>` statement) whose expression is a call of `use` / `ctx.use` of an op body, or of `run`, `settle`, `asResult` imported from `@better-effect/core`. Reported on the statement expression (the call, or the `void` expression). Fix `fix`: insert `await ` before the call, or replace `void ` by `await `.
- `floatingOp`: an op is built and never run: an expression statement that is an `op()(...)` or `airlock(...)(...)` call, or a non-exported constant initialised with such a call that has no other reference in the file (reported on the constant name). No fix (running it needs a deliberate choice of `use` or `run`). In typed mode it also covers an expression statement whose type is `Op<...>` (for example a dropped call of an op factory); there the editor suggestion `awaitUse` wraps it as `await use(<expr>)` when `use` is in scope.

Rule contract:
- Recognised names: `use` is the property named `use` of the first parameter of the body function of an `op()(...)` call imported from `@better-effect/core` (destructured binding or `ctx.use`); `run`, `settle`, `asResult` count only when imported from `@better-effect/core` (alias aware). A `use` from `react` or any local function of the same name is not judged.
- `fail(...)` as a statement is owned by `no-fail-without-return` (one owner per construct, no double report); this rule does not report it although the catalogue text names `fail`.
- Fix safety: `await` is inserted only when the nearest enclosing function is `async`, or the statement is at module top level. In a non-async function the report stays without fix. `settle(x);` and `asResult(x);` inside an op body with `use` in scope are fixed to `await use(settle(x));` (they return an op, which only `use` or `run` can run); outside an op body they are reported without fix.
- `void <call>` is NOT an accepted discard: it is reported and fixed. Accepted (no report): awaited, returned, yielded to a caller by an arrow expression body, assigned to a binding, passed as an argument (including elements of an array literal given to `Promise.all`), chained (`run(...).then(...)` is the business of the borrowed `no-floating-promises`).
- Typed mode (`@typed`): only the typed `floatingOp` branch needs `parserServices.program` and a `TypeChecker` (D-YE-01, D-YE-11: no runtime `typescript` import). Without it the rule reports the syntactic ids only, never the typed one, and never crashes. oxlint has no type information, so there only the syntactic part runs.
- Idempotent: after the fix, a second run reports nothing for the fixed statement. Same output in oxlint, ESLint 10 and rslint for the syntactic part.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output when a fix or suggestion applies). Positions are 1-based line:column of the reported node.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-floating-op` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint unless a scenario says otherwise
  And no type information is used unless a scenario is tagged @typed
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:auto @QG-10 @DL-15
Scenario: `use(sub);` inside an op body is fixed to `await use(sub);`
  Given the source below
  When the rule runs
  Then it reports `floatingCall` at 4:3
  And applying the fix gives the second block
  And indentation, comments and the rest of the file are unchanged
```
```ts
import { op } from '@better-effect/core';
const sub = op()(async () => 1);
export const main = op()(async ({ use }) => {
  use(sub);
});
```
```ts
import { op } from '@better-effect/core';
const sub = op()(async () => 1);
export const main = op()(async ({ use }) => {
  await use(sub);
});
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:auto @QG-10
Scenario: `ctx.use(sub);` through a context identifier is fixed the same way
  Given the source below
  When the rule runs
  Then it reports `floatingCall` at 4:3
  And applying the fix gives the second block
```
```ts
import { op } from '@better-effect/core';
const sub = op()(async () => 1);
export const main = op()(async (ctx) => {
  ctx.use(sub);
});
```
```ts
import { op } from '@better-effect/core';
const sub = op()(async () => 1);
export const main = op()(async (ctx) => {
  await ctx.use(sub);
});
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:auto @QG-10
Scenario: `run(op, deps);` inside an async function is fixed to `await run(op, deps);`
  Given the source below
  When the rule runs
  Then it reports `floatingCall` at 4:3
  And applying the fix gives the second block
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
export async function main(): Promise<void> {
  run(job, {});
}
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
export async function main(): Promise<void> {
  await run(job, {});
}
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:auto @QG-10
Scenario: `run(op, deps);` at module top level is fixed with top-level await
  Given the source below
  When the rule runs
  Then it reports `floatingCall` at 3:1
  And applying the fix gives the second block
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
run(job, {});
export {};
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
await run(job, {});
export {};
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:auto @QG-10
Scenario: a dropped `settle(x);` inside an op body is wrapped in `await use(...)`
  Given the source below
  When the rule runs
  Then it reports `floatingCall` at 4:3
  And applying the fix gives the second block
  And the fix does not write `await settle(sub)`, because `settle` returns an op
```
```ts
import { op, settle } from '@better-effect/core';
const sub = op()(async () => 1);
export const main = op()(async ({ use }) => {
  settle(sub);
});
```
```ts
import { op, settle } from '@better-effect/core';
const sub = op()(async () => 1);
export const main = op()(async ({ use }) => {
  await use(settle(sub));
});
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:none @QG-10
Scenario: a dropped `settle(x);` outside an op body is reported without fix
  Given the source below
  When the rule runs
  Then it reports `floatingCall` at 3:1
  And no fix is offered, because running the op needs `run` and its deps, a choice for the author
```
```ts
import { op, settle } from '@better-effect/core';
const sub = op()(async () => 1);
settle(sub);
export {};
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:auto @QG-10 @DL-15
Scenario: `void` is not an accepted discard: `void run(...)` is reported and fixed
  Given the source below
  When the rule runs
  Then it reports `floatingCall` at 4:3 (the `void` expression)
  And applying the fix replaces `void ` by `await ` and gives the second block
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
export async function main(): Promise<void> {
  void run(job, {});
}
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
export async function main(): Promise<void> {
  await run(job, {});
}
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:none @QG-10
Scenario: a dropped call in a non-async function is reported without fix
  Given the source below
  When the rule runs
  Then it reports `floatingCall` at 4:3
  And no fix is offered, because `await` is not allowed in a non-async function
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
export function main(): void {
  run(job, {});
}
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:none @QG-10
Scenario: a dropped `use` in a nested non-async callback of an op body is reported without fix
  Given the source below
  When the rule runs
  Then it reports `floatingCall` at 5:5
  And no fix is offered
```
```ts
import { op } from '@better-effect/core';
const sub = op()(async () => 1);
export const main = op()(async ({ use }) => {
  [1, 2].forEach(() => {
    use(sub);
  });
});
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:none @QG-10
Scenario: an op built and dropped as a statement is reported, no fix
  Given the source below
  When the rule runs
  Then it reports `floatingOp` at 2:1
  And no fix is offered
```
```ts
import { op } from '@better-effect/core';
op()(async () => 1);
export {};
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:none @QG-10
Scenario: an op constant that is never referenced is reported, no fix
  Given the source below
  When the rule runs
  Then it reports `floatingOp` at 2:7 (the constant name `unused`)
  And no fix is offered
  And `kept` (referenced) and `shared` (exported) are not reported
```
```ts
import { op } from '@better-effect/core';
const unused = op()(async () => 1);
const kept = op()(async () => 2);
export const shared = op()(async () => 3);
export const all = [kept];
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:none @QG-10
Scenario: valid, results that are awaited, returned, assigned or passed on are accepted
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, run } from '@better-effect/core';
const sub = op()(async () => 1);
const job = op()(async () => 2);
export const main = op()(async ({ use }) => {
  await use(sub);
  const a = await use(sub);
  return use(sub);
});
export async function go(): Promise<number> {
  const r = await run(job, {});
  const p = run(job, {});
  await Promise.all([run(job, {}), run(job, {})]);
  void p;
  void r;
  return 1;
}
export const lazy = async () => run(job, {});
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:none @QG-10
Scenario: valid, a `use` from another package is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { use } from 'react';
import type { Context } from 'react';
declare const theme: Context<string>;
export function Label(): string {
  use(theme);
  return 'x';
}
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:none @QG-10
Scenario: valid, a local function named `use` or `run` that is not the op context or core is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
declare function run(job: unknown, deps: object): Promise<void>;
export async function main(): Promise<void> {
  run({}, {});
}
export const holder = { use(x: number): number { return x; } };
holder.use(1);
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:none @QG-10
Scenario: valid, `fail(...)` as a statement is left to `no-fail-without-return`
  Given the source below
  When the rule runs
  Then it reports nothing from this rule
```
```ts
import { op } from '@better-effect/core';
class NotFound extends Error {}
export const main = op<{ errors: NotFound }>()(async ({ fail }) => {
  fail(new NotFound());
});
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:suggest @typed @D-YE-01 @D-YE-11 @QG-10
Scenario: typed: a dropped call of an op factory is reported with suggestion `awaitUse`
  Given type information is available (ESLint with a type-aware parser, or rslint) and the source below
  When the rule runs
  Then it reports `floatingOp` at 5:3
  And it offers suggestion `awaitUse` and no autofix
  And applying suggestion `awaitUse` gives the second block
```
```ts
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
declare function verify(id: string): Op<void, never, {}>;
export const main = op()(async ({ use }) => {
  verify('a');
});
```
```ts
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
declare function verify(id: string): Op<void, never, {}>;
export const main = op()(async ({ use }) => {
  await use(verify('a'));
});
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:none @typed @D-YE-01 @D-YE-11
Scenario: without type information the typed branch stays silent and nothing crashes
  Given the host is oxlint (no `parserServices.program`) and the source of the previous scenario
  When the rule runs
  Then it reports nothing
  And it does not crash
  And the syntactic scenarios above behave the same as in ESLint
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:auto @QG-10
Scenario: same output in all hosts
  Given the source of the scenario "`use(sub);` inside an op body is fixed to `await use(sub);`"
  When the rule runs
  Then the rule runs with --fix in oxlint, ESLint 10 and rslint
  And every host reports `floatingCall` at 4:3 with the same message text
  And every host produces the same output
```

```gherkin
@rule:no-floating-op @phase3 @catalogue:1 @fix:auto @QG-10
Scenario: idempotent second pass
  Given the output of the scenario "`use(sub);` inside an op body is fixed to `await use(sub);`"
  When the rule runs
  Then the rule runs again on the output
  And it reports nothing and applies nothing
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt, reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';

// Syntactic table: every host (ESLint, oxlint). Fix cases carry the fixed text as `output`; the harness adds
// an idempotency case for each. Reports without a fix use `output: null`. The typed table is ESLint only
// (projectService against the typed fixture): its report has a suggestion and no autofix. The untyped hosts
// must stay silent for the @typed scenario (it is also a valid case of the first table).
const lines = (...rows: string[]): string => rows.join('\n');
const call = (line: number, column: number): ExpectedReport =>
  reportAt('floatingCall', line, column);
const op = (line: number, column: number): ExpectedReport => reportAt('floatingOp', line, column);

const valid: ValidCase[] = [
  {
    name: '[no-floating-op] valid, results that are awaited, returned, assigned or passed on are accepted',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'const job = op()(async () => 2);',
      'export const main = op()(async ({ use }) => {',
      '  await use(sub);',
      '  const a = await use(sub);',
      '  return use(sub);',
      '});',
      'export async function go(): Promise<number> {',
      '  const r = await run(job, {});',
      '  const p = run(job, {});',
      '  await Promise.all([run(job, {}), run(job, {})]);',
      '  void p;',
      '  void r;',
      '  return 1;',
      '}',
      'export const lazy = async () => run(job, {});',
    ),
  },
  {
    name: '[no-floating-op] valid, a `use` from another package is not judged',
    code: lines(
      "import { use } from 'react';",
      "import type { Context } from 'react';",
      'declare const theme: Context<string>;',
      'export function Label(): string {',
      '  use(theme);',
      "  return 'x';",
      '}',
    ),
  },
  {
    name: '[no-floating-op] valid, a local function named `use` or `run` that is not the op context or core is not judged',
    code: lines(
      'declare function run(job: unknown, deps: object): Promise<void>;',
      'export async function main(): Promise<void> {',
      '  run({}, {});',
      '}',
      'export const holder = { use(x: number): number { return x; } };',
      'holder.use(1);',
    ),
  },
  {
    name: '[no-floating-op] valid, `fail(...)` as a statement is left to `no-fail-without-return`',
    code: lines(
      "import { op } from '@better-effect/core';",
      'class NotFound extends Error {}',
      'export const main = op<{ errors: NotFound }>()(async ({ fail }) => {',
      '  fail(new NotFound());',
      '});',
    ),
  },
  {
    name: '[no-floating-op] without type information the typed branch stays silent and nothing crashes',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      'declare function verify(id: string): Op<void, never, {}>;',
      'export const main = op()(async ({ use }) => {',
      "  verify('a');",
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-floating-op] `use(sub);` inside an op body is fixed to `await use(sub);`',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  use(sub);',
      '});',
    ),
    errors: [call(4, 3)],
    output: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  await use(sub);',
      '});',
    ),
  },
  {
    name: '[no-floating-op] `ctx.use(sub);` through a context identifier is fixed the same way',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async (ctx) => {',
      '  ctx.use(sub);',
      '});',
    ),
    errors: [call(4, 3)],
    output: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async (ctx) => {',
      '  await ctx.use(sub);',
      '});',
    ),
  },
  {
    name: '[no-floating-op] `run(op, deps);` inside an async function is fixed to `await run(op, deps);`',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  run(job, {});',
      '}',
    ),
    errors: [call(4, 3)],
    output: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  await run(job, {});',
      '}',
    ),
  },
  {
    name: '[no-floating-op] `run(op, deps);` at module top level is fixed with top-level await',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'run(job, {});',
      'export {};',
    ),
    errors: [call(3, 1)],
    output: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'await run(job, {});',
      'export {};',
    ),
  },
  {
    name: '[no-floating-op] a dropped `settle(x);` inside an op body is wrapped in `await use(...)`',
    code: lines(
      "import { op, settle } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  settle(sub);',
      '});',
    ),
    errors: [call(4, 3)],
    output: lines(
      "import { op, settle } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  await use(settle(sub));',
      '});',
    ),
  },
  {
    name: '[no-floating-op] a dropped `settle(x);` outside an op body is reported without fix',
    code: lines(
      "import { op, settle } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'settle(sub);',
      'export {};',
    ),
    errors: [call(3, 1)],
    output: null,
  },
  {
    name: '[no-floating-op] `void` is not an accepted discard: `void run(...)` is reported and fixed',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  void run(job, {});',
      '}',
    ),
    errors: [call(4, 3)],
    output: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  await run(job, {});',
      '}',
    ),
  },
  {
    name: '[no-floating-op] a dropped call in a non-async function is reported without fix',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export function main(): void {',
      '  run(job, {});',
      '}',
    ),
    errors: [call(4, 3)],
    output: null,
  },
  {
    name: '[no-floating-op] a dropped `use` in a nested non-async callback of an op body is reported without fix',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  [1, 2].forEach(() => {',
      '    use(sub);',
      '  });',
      '});',
    ),
    errors: [call(5, 5)],
    output: null,
  },
  {
    name: '[no-floating-op] an op built and dropped as a statement is reported, no fix',
    code: lines("import { op } from '@better-effect/core';", 'op()(async () => 1);', 'export {};'),
    errors: [op(2, 1)],
    output: null,
  },
  {
    name: '[no-floating-op] an op constant that is never referenced is reported, no fix',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const unused = op()(async () => 1);',
      'const kept = op()(async () => 2);',
      'export const shared = op()(async () => 3);',
      'export const all = [kept];',
    ),
    errors: [op(2, 7)],
    output: null,
  },
];

/** Expected `floatingOp` report at a 1-based position that carries the given suggestions. */
function awaitUse(
  line: number,
  column: number,
  suggestions: readonly { readonly messageId: string; readonly output: string }[],
): ExpectedReport {
  return { ...reportWithSuggestions('floatingOp', suggestions), line, column };
}

const typedInvalid: InvalidCase[] = [
  {
    name: '[no-floating-op] typed: a dropped call of an op factory is reported with suggestion awaitUse',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      'declare function verify(id: string): Op<void, never, {}>;',
      'export const main = op()(async ({ use }) => {',
      "  verify('a');",
      '});',
    ),
    errors: [
      awaitUse(5, 3, [
        {
          messageId: 'awaitUse',
          output: lines(
            "import { op } from '@better-effect/core';",
            "import type { Op } from '@better-effect/core';",
            'declare function verify(id: string): Op<void, never, {}>;',
            'export const main = op()(async ({ use }) => {',
            "  await use(verify('a'));",
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
];

runRuleCases(
  'no-floating-op',
  noFloatingOpRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'no-floating-op (typed)',
  noFloatingOpRule,
  { valid: [], invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
