/*
# Feature: yagni-effect/no-detached-work (packages/lint, src/rules/no-detached-work.ts)

Task T-922 (lint backlog batch B, plan row §3.2 #37; QG-10 G5; Q-C08-04 open). Catalogue row #37 `no-detached-work`, severity error, needs syntax-subset, fix none, engine L1, preset letter R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/no-detached-work`. Unit tests are generated from this BDD description.

Structured concurrency says every piece of work has an owner that waits for it and can cancel it. `void run(...)`, and timer or microtask callbacks that start ops, create work that outlives the code that started it: nobody awaits it, the run signal of the caller never reaches it, and its failure is an outcome nobody reads. `detach` (an explicit, named escape hatch) is open as Q-C08-04, so nothing is exempt for now.

Message id and text (catalogue):
- `detachedWork`: "Work is started outside the structured scope (`queueMicrotask`, `setTimeout` or `setImmediate` callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it. Fix: Use `s.spawn` inside a scope."

Rule contract:
- Severity `error`; no options; mode `syntax-subset`, no type information; identical in oxlint, ESLint 10 and rslint. Fix kind `none` (the owner scope is a design choice).
- Offending calls, each reported once, on the call expression (position of the callee start):
  1. `run(...)` of `run` imported from `@better-effect/core` (alias aware) or `use(...)` of the op context (destructured `use`, alias aware, or `<ctx>.use`), when it is the operand of `void` (`void run(...)`, `void use(...)`).
  2. A call of `run(...)` or of the op-context `use(...)`, or an op build `op(...)(...)` / `airlock(...)(...)` (core imports), that sits inside a function expression or arrow function passed directly as the callback argument of `queueMicrotask`, `setTimeout`, `setInterval` or `setImmediate`, whether or not it is voided, awaited or returned inside that callback.
- One report per offending call. A `void use(x)` inside a timer callback is ONE report, not two. When an op build is itself an argument of a reported `run(...)`/`use(...)` call, only the outer call is reported.
- `use` is recognised only as a member of the context parameter of an op body (the function passed to `op(...)`), so a `use` of another library (for example `use` from `react`) or a local function named `use` is not judged.
- Not reported: `await run(...)` and `return run(...)` statements, a `run(...)` whose result is assigned (`const r = run(...)`), `s.spawn(...)` (the structured way), a timer whose callback calls other functions only, a callback passed by reference (`setTimeout(go, 0)`: the rule cannot see its body), a `run` of another library, and a dropped (not voided) `run(...)` statement, which is `no-floating-op`'s construct.
- Blind spots, accepted (syntax-subset): `void run(...).then(f)` (the operand of `void` is the `.then` call, not `run`), and work started from a function that a timer calls by reference.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source). Positions are 1-based line:column of the reported node, verified by script. No fix, so no output blocks.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-detached-work` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And no type information is used
```

```gherkin
@rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
Scenario: `void run(...)` at module level and inside a function is reported
  Given the source below
  When the rule runs
  Then it reports `detachedWork` at 4:6 covering "run(job, {})"
  And it reports `detachedWork` at 6:8 covering "run(job, {})"
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);

void run(job, {});
export function start(): void {
  void run(job, {});
}
```

```gherkin
@rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
Scenario: a timer callback that calls `run` is reported on the `run` call
  Given the source below
  When the rule runs
  Then it reports `detachedWork` at 3:18 covering "run(job, {})"
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
setTimeout(() => run(job, {}), 0);
```

```gherkin
@rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
Scenario: `queueMicrotask(() => { void use(task) })` inside an op body gives one report
  Given the source below
  When the rule runs
  Then it reports `detachedWork` at 5:31 covering "use(task)"
  And it reports nothing else for the same call
```
```ts
import { op } from '@better-effect/core';
const task = op()(async () => 1);
export const main = op()(async ({ use }) => {
  await use(task);
  queueMicrotask(() => { void use(task); });
});
```

```gherkin
@rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
Scenario: `setInterval` and `setImmediate` callbacks, through `ctx.use` and an aliased `run`
  Given the source below
  When the rule runs
  Then it reports `detachedWork` at 5:23 covering "go(job, {})"
  And it reports `detachedWork` at 7:22 covering "ctx.use(task)"
```
```ts
import { op, run as go } from '@better-effect/core';
const job = op()(async () => 1);
const task = op()(async () => 2);
export const main = op()(async (ctx) => {
  setInterval(() => { go(job, {}); }, 1000);
  await ctx.use(task);
  setImmediate(() => ctx.use(task));
});
```

```gherkin
@rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
Scenario: an op built inside a timer callback is reported on the build call
  Given the source below
  When the rule runs
  Then it reports `detachedWork` at 2:20 covering "op()("
```
```ts
import { op } from '@better-effect/core';
setTimeout(() => { op()(async () => 1); }, 0);
```

```gherkin
@rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
Scenario: an op build that is an argument of a reported `run` is not reported twice
  Given the source below
  When the rule runs
  Then it reports `detachedWork` at 2:18 covering "run(op()(async () => 1), {})"
  And it reports nothing for the inner `op()(...)` call
```
```ts
import { op, run } from '@better-effect/core';
setTimeout(() => run(op()(async () => 1), {}), 0);
```

```gherkin
@rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
Scenario: valid: owned work and timers that start no op
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, run, scope } from '@better-effect/core';
const job = op()(async () => 1);
const task = op()(async () => 2);
setTimeout(() => console.log('tick'), 0);
export async function main(): Promise<void> {
  await run(job, {});
  const outcome = run(job, {});
  await outcome;
}
export const owned = scope(async (s) => {
  s.spawn(task);
}, { onExit: 'join' });
export const nested = op()(async ({ use }) => {
  const value = await use(task);
  return value;
});
```

```gherkin
@rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
Scenario: valid: a dropped `run(...)` statement belongs to `no-floating-op`, not to this rule
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
export async function main(): Promise<void> {
  run(job, {});
}
```

```gherkin
@rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
Scenario: valid: a `run` or `use` of another library, and a timer callback passed by reference
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { use } from 'react';
import { run } from 'some-runner';
import { op } from '@better-effect/core';
declare function go(): void;
declare const resource: Promise<number>;
export function view(): number {
  void use(resource);
  void run(() => 1);
  setTimeout(() => run(() => 2), 0);
  setTimeout(go, 0);
  return 1;
}
export const main = op()(async () => 1);
```

```gherkin
@rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
Scenario: exceptional: `void use(...)` outside an op body is not the op context's `use`
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function use(x: unknown): Promise<void>;
const task = op()(async () => 1);
export async function plain(): Promise<void> {
  void use(task);
  queueMicrotask(() => { void use(task); });
}
```

```gherkin
@rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
Scenario: exceptional: `void run(...).then(...)` is a documented blind spot
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
export function start(): void {
  void run(job, {}).then(() => undefined);
}
```

```gherkin
@rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `detachedWork` at 3:6 covering "run(report, { ok: true })" with the same message text
  And no host offers a fix or a suggestion
```
```ts
import { op, run } from '@better-effect/core';
const report = op()(async () => 'done');
void run(report, { ok: true });
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { noDetachedWorkRule } from '../../src/rules/no-detached-work.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] valid: owned work and timers that start no op',
    code: lines(
      "import { op, run, scope } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'const task = op()(async () => 2);',
      "setTimeout(() => console.log('tick'), 0);",
      'export async function main(): Promise<void> {',
      '  await run(job, {});',
      '  const outcome = run(job, {});',
      '  await outcome;',
      '}',
      'export const owned = scope(async (s) => {',
      '  s.spawn(task);',
      "}, { onExit: 'join' });",
      'export const nested = op()(async ({ use }) => {',
      '  const value = await use(task);',
      '  return value;',
      '});',
    ),
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] valid: a dropped `run(...)` statement belongs to `no-floating-op`, not to this rule',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  run(job, {});',
      '}',
    ),
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] valid: a `run` or `use` of another library, and a timer callback passed by reference',
    code: lines(
      "import { use } from 'react';",
      "import { run } from 'some-runner';",
      "import { op } from '@better-effect/core';",
      'declare function go(): void;',
      'declare const resource: Promise<number>;',
      'export function view(): number {',
      '  void use(resource);',
      '  void run(() => 1);',
      '  setTimeout(() => run(() => 2), 0);',
      '  setTimeout(go, 0);',
      '  return 1;',
      '}',
      'export const main = op()(async () => 1);',
    ),
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: "[no-detached-work] exceptional: `void use(...)` outside an op body is not the op context's `use`",
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function use(x: unknown): Promise<void>;',
      'const task = op()(async () => 1);',
      'export async function plain(): Promise<void> {',
      '  void use(task);',
      '  queueMicrotask(() => { void use(task); });',
      '}',
    ),
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] exceptional: `void run(...).then(...)` is a documented blind spot',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export function start(): void {',
      '  void run(job, {}).then(() => undefined);',
      '}',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] `void run(...)` at module level and inside a function is reported',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      '',
      'void run(job, {});',
      'export function start(): void {',
      '  void run(job, {});',
      '}',
    ),
    errors: [
      suggest(reportAt('detachedWork', 4, 6), []),
      suggest(reportAt('detachedWork', 6, 8), []),
    ],
    output: null,
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] a timer callback that calls `run` is reported on the `run` call',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'setTimeout(() => run(job, {}), 0);',
    ),
    errors: [suggest(reportAt('detachedWork', 3, 18), [])],
    output: null,
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] `queueMicrotask(() => { void use(task) })` inside an op body gives one report',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  await use(task);',
      '  queueMicrotask(() => { void use(task); });',
      '});',
    ),
    errors: [suggest(reportAt('detachedWork', 5, 31), [])],
    output: null,
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] `setInterval` and `setImmediate` callbacks, through `ctx.use` and an aliased `run`',
    code: lines(
      "import { op, run as go } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'const task = op()(async () => 2);',
      'export const main = op()(async (ctx) => {',
      '  setInterval(() => { go(job, {}); }, 1000);',
      '  await ctx.use(task);',
      '  setImmediate(() => ctx.use(task));',
      '});',
    ),
    errors: [
      suggest(reportAt('detachedWork', 5, 23), []),
      suggest(reportAt('detachedWork', 7, 22), []),
    ],
    output: null,
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] an op built inside a timer callback is reported on the build call',
    code: lines(
      "import { op } from '@better-effect/core';",
      'setTimeout(() => { op()(async () => 1); }, 0);',
    ),
    errors: [suggest(reportAt('detachedWork', 2, 20), [])],
    output: null,
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] an op build that is an argument of a reported `run` is not reported twice',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'setTimeout(() => run(op()(async () => 1), {}), 0);',
    ),
    errors: [suggest(reportAt('detachedWork', 2, 18), [])],
    output: null,
  },
  // @rule:no-detached-work @phase3 @catalogue:37 @fix:none @QG-10 @Q-C08-04
  {
    name: '[no-detached-work] same output in all hosts',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      "const report = op()(async () => 'done');",
      'void run(report, { ok: true });',
    ),
    errors: [suggest(reportAt('detachedWork', 3, 6), [])],
    output: null,
  },
];

runRuleCases(
  'no-detached-work',
  noDetachedWorkRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
