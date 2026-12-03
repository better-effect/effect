/*
# Feature: yagni-effect/no-orphan-promise (packages/lint, src/rules/no-orphan-promise.ts)

Task T-928 (lint backlog batch B, plan row §3.2 #33; QG-10 G3; DV-06). Catalogue row #33 `no-orphan-promise`, severity error (voice), needs types, fix none, engine L2 (ESLint 10 + typescript-eslint, see the plan §1.1 and S-lint-04), preset letter R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/no-orphan-promise`. Unit tests are generated from this BDD description.

A promise that an op starts and nobody awaits is invisible to the run: cancellation cannot reach it, its rejection is an unhandled rejection, and the op may finish before it does. `@typescript-eslint/no-floating-promises` catches the plain case but accepts `void p` and `p.catch(() => {})` (the plan sets `ignoreVoid: false` for the borrowed rule, but a `.catch` that swallows still hides the orphan). This rule is the op-specific, type-aware version: inside an op body, an expression statement whose value is a promise is an orphan, however it is dressed.

Message id and text (catalogue):
- `orphanPromise`: "A promise is started inside an op and not awaited, returned or given to a scope, so cancel cannot reach it (`void p` and `.catch(() => {})` do not count). Fix: Await it, or wrap it in an airlock op and give that op to `s.spawn(...)` so the scope waits for it."

Rule contract:
- Severity `error`; no options; mode `types` (L2). It needs `parserServices.program` and a `TypeChecker` (typescript-eslint with `projectService`); no runtime `typescript` import (D-YE-01, D-YE-11). Without type information (oxlint, rslint 0.10, ESLint without a type-aware parser) the rule returns an empty visitor: it reports nothing, never crashes, and never reports on syntax alone (S-lint-04).
- Scope: lexically inside an op body, that is the function passed to `op(...)`/`op()(...)` imported from `@better-effect/core` (alias aware), including nested functions (a promise started in a callback is as orphaned), except inside the callback of an `airlock(...)(callback)` call (promise land: `no-floating-promises` owns it) and outside any op body (the borrowed rule owns it).
- Judged statement: an `ExpressionStatement` whose expression is, after peeling `void`, a call, a member chain or any other expression whose checked type is thenable: the type, or one member of a union type, has a callable `then` property. `any` and `unknown` are not thenable. Covered shapes: `p;`-like calls (`save(1);`), `void save(1);`, `save(1).catch(() => {});`, `save(1).then(f);`, `save(1).finally(f);`, calls returning `PromiseLike` or a custom thenable, unions that contain a promise.
- Reported node: the expression of the statement (for `void save(1);` the whole `void save(1)` unary expression; for a chain the whole call), position of its first token.
- Accepted (no report): the expression is awaited (`await save(1);`), the statement is a `return`, the value is assigned or declared (`const p = save(1);`: tracking what happens to `p` is out of scope), the promise is an argument of another call (`Promise.all([save(1)])`, `s.spawn(wrap(save(1)))`), a `s.spawn(task)` call (its `Task` result has no `then`), a call whose type is not thenable, calls of the op context `use` and of core `run`/`settle`/`asResult` (their dropped results are `no-floating-op`'s construct: one owner per construct). In a compound statement (`&&`, `||`, `??`, `?:`, comma) each dropped value is judged on its own: a direct call of the op-context `use` or of `run`, `settle` or `asResult` imported by name is left to `no-floating-op`, and every other thenable dropped value is reported on that value (see `ai-plans/bdd/lint/no-floating-op-compound.feature.md`).
- No fix and no suggestion: the right remedy (await, or an airlock op given to `s.spawn`) is a design choice.
- Host note for the spec: typed cases need the typed fixture file `test/fixtures/typed/file.ts` and the shim `test/fixtures/typed/core-shim.d.ts` (T-900). `scope`/`spawn` are core wave B and are not in the shim, so the sources declare a minimal local `s` where needed.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source). Scenarios tagged `@typed` need type information. Positions are 1-based line:column of the reported node, verified by script. No fix, so no output blocks.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-orphan-promise` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is ESLint 10 with typescript-eslint `projectService` unless a scenario says otherwise
  And type information is available unless a scenario says otherwise
```

```gherkin
@rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
Scenario: typed: `void save(x)` in an op body is reported
  Given the source below
  When the rule runs
  Then it reports `orphanPromise` at 4:3 covering "void save(1)"
```
```ts
import { op } from '@better-effect/core';
declare function save(x: number): Promise<void>;
export const main = op()(async () => {
  void save(1);
});
```

```gherkin
@rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
Scenario: typed: a statement `save(x).catch(() => {})` in an op body is reported
  Given the source below
  When the rule runs
  Then it reports `orphanPromise` at 4:3 covering "save(2).catch(() => {})"
```
```ts
import { op } from '@better-effect/core';
declare function save(x: number): Promise<void>;
export const main = op()(async () => {
  save(2).catch(() => {});
});
```

```gherkin
@rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
Scenario: typed: a bare call, a `.then` chain and a `.finally` chain are reported
  Given the source below
  When the rule runs
  Then it reports `orphanPromise` at 4:3 covering "save(3);"
  And it reports `orphanPromise` at 5:3 covering "save(4).then(() => undefined)"
  And it reports `orphanPromise` at 6:3 covering "save(5).finally(() => undefined)"
```
```ts
import { op } from '@better-effect/core';
declare function save(x: number): Promise<void>;
export const main = op()(async () => {
  save(3);
  save(4).then(() => undefined);
  save(5).finally(() => undefined);
});
```

```gherkin
@rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
Scenario: typed: a `PromiseLike` result and a union that contains a promise are thenable
  Given the source below
  When the rule runs
  Then it reports `orphanPromise` at 5:3 covering "later();"
  And it reports `orphanPromise` at 6:3 covering "maybe();"
```
```ts
import { op } from '@better-effect/core';
declare function later(): PromiseLike<number>;
declare function maybe(): Promise<void> | undefined;
export const main = op()(async () => {
  later();
  maybe();
});
```

```gherkin
@rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
Scenario: typed: an orphan started in a nested callback of an op body is reported
  Given the source below
  When the rule runs
  Then it reports `orphanPromise` at 6:5 covering "void save(item)"
```
```ts
import { op } from '@better-effect/core';
declare function save(x: number): Promise<void>;
declare const items: readonly number[];
export const main = op()(async () => {
  items.forEach((item) => {
    void save(item);
  });
});
```

```gherkin
@rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
Scenario: typed: awaited, returned, assigned, passed on, spawned and non-promise statements are fine
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function save(x: number): Promise<void>;
declare function plain(x: number): number;
declare function wrap(p: Promise<void>): unknown;
declare const s: { spawn(job: unknown): { readonly done: Promise<unknown>; abort(): void } };
declare const task: unknown;
export const main = op()(async () => {
  await save(1);
  const p = save(2);
  await p;
  await Promise.all([save(3), save(4)]);
  wrap(save(5));
  s.spawn(task);
  plain(6);
  return save(7);
});
```

```gherkin
@rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
Scenario: typed: a dropped `use(...)` call is `no-floating-op`'s construct, not this rule's
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
const sub = op()(async () => 1);
export const main = op()(async ({ use }) => {
  use(sub);
});
```

```gherkin
@rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
Scenario: typed: the same `void save(x)` outside an op body is left to the borrowed rule
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
declare function save(x: number): Promise<void>;
export function plain(): void {
  void save(1);
  save(2).catch(() => {});
}
```

```gherkin
@rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
Scenario: typed: an airlock callback is promise land, not an op body
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { airlock } from '@better-effect/core';
declare function classify(e: unknown): never;
declare function save(x: number): Promise<void>;
export const job = airlock({ classify })(async () => {
  void save(1);
  return 1;
});
```

```gherkin
@rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
Scenario: typed: `any` and `unknown` values are not thenable
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function opaque(): unknown;
declare function loose(): ReturnType<typeof JSON.parse>;
export const main = op()(async () => {
  opaque();
  loose();
});
```

```gherkin
@rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
Scenario: exceptional: without type information nothing is reported and nothing crashes
  Given the host has no program (oxlint, rslint, or ESLint without `projectService`)
  And the source below
  When the rule runs
  Then it reports nothing
  And it does not crash
```
```ts
import { op } from '@better-effect/core';
declare function store(x: number): Promise<void>;
export const main = op()(async () => {
  void store(1);
  store(2).catch(() => {});
});
```

```gherkin
@rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
Scenario: same diagnostics in every host that has type information
  Given the source below
  When the rule runs in ESLint 10 with `projectService`
  Then it reports `orphanPromise` at 4:3 covering "void persist(7)"
  And in oxlint and rslint the same source reports nothing (no program, the rule is L2 only)
  And no host crashes
```
```ts
import { op } from '@better-effect/core';
declare function persist(x: number): Promise<void>;
export const main = op()(async () => {
  void persist(7);
});
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { noOrphanPromiseRule } from '../../src/rules/no-orphan-promise.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] exceptional: without type information nothing is reported and nothing crashes',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function store(x: number): Promise<void>;',
      'export const main = op()(async () => {',
      '  void store(1);',
      '  store(2).catch(() => {});',
      '});',
    ),
  },
];

const typedValid: ValidCase[] = [
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: awaited, returned, assigned, passed on, spawned and non-promise statements are fine',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function save(x: number): Promise<void>;',
      'declare function plain(x: number): number;',
      'declare function wrap(p: Promise<void>): unknown;',
      'declare const s: { spawn(job: unknown): { readonly done: Promise<unknown>; abort(): void } };',
      'declare const task: unknown;',
      'export const main = op()(async () => {',
      '  await save(1);',
      '  const p = save(2);',
      '  await p;',
      '  await Promise.all([save(3), save(4)]);',
      '  wrap(save(5));',
      '  s.spawn(task);',
      '  plain(6);',
      '  return save(7);',
      '});',
    ),
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: "[no-orphan-promise] typed: a dropped `use(...)` call is `no-floating-op`'s construct, not this rule's",
    code: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  use(sub);',
      '});',
    ),
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: the same `void save(x)` outside an op body is left to the borrowed rule',
    code: lines(
      'declare function save(x: number): Promise<void>;',
      'export function plain(): void {',
      '  void save(1);',
      '  save(2).catch(() => {});',
      '}',
    ),
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: an airlock callback is promise land, not an op body',
    code: lines(
      "import { airlock } from '@better-effect/core';",
      'declare function classify(e: unknown): never;',
      'declare function save(x: number): Promise<void>;',
      'export const job = airlock({ classify })(async () => {',
      '  void save(1);',
      '  return 1;',
      '});',
    ),
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: `any` and `unknown` values are not thenable',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function opaque(): unknown;',
      'declare function loose(): ReturnType<typeof JSON.parse>;',
      'export const main = op()(async () => {',
      '  opaque();',
      '  loose();',
      '});',
    ),
  },
];

const typedInvalid: InvalidCase[] = [
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: `void save(x)` in an op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function save(x: number): Promise<void>;',
      'export const main = op()(async () => {',
      '  void save(1);',
      '});',
    ),
    errors: [suggest(reportAt('orphanPromise', 4, 3), [])],
    output: null,
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: a statement `save(x).catch(() => {})` in an op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function save(x: number): Promise<void>;',
      'export const main = op()(async () => {',
      '  save(2).catch(() => {});',
      '});',
    ),
    errors: [suggest(reportAt('orphanPromise', 4, 3), [])],
    output: null,
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: a bare call, a `.then` chain and a `.finally` chain are reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function save(x: number): Promise<void>;',
      'export const main = op()(async () => {',
      '  save(3);',
      '  save(4).then(() => undefined);',
      '  save(5).finally(() => undefined);',
      '});',
    ),
    errors: [
      suggest(reportAt('orphanPromise', 4, 3), []),
      suggest(reportAt('orphanPromise', 5, 3), []),
      suggest(reportAt('orphanPromise', 6, 3), []),
    ],
    output: null,
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: a `PromiseLike` result and a union that contains a promise are thenable',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function later(): PromiseLike<number>;',
      'declare function maybe(): Promise<void> | undefined;',
      'export const main = op()(async () => {',
      '  later();',
      '  maybe();',
      '});',
    ),
    errors: [
      suggest(reportAt('orphanPromise', 5, 3), []),
      suggest(reportAt('orphanPromise', 6, 3), []),
    ],
    output: null,
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: an orphan started in a nested callback of an op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function save(x: number): Promise<void>;',
      'declare const items: readonly number[];',
      'export const main = op()(async () => {',
      '  items.forEach((item) => {',
      '    void save(item);',
      '  });',
      '});',
    ),
    errors: [suggest(reportAt('orphanPromise', 6, 5), [])],
    output: null,
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] same diagnostics in every host that has type information',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function persist(x: number): Promise<void>;',
      'export const main = op()(async () => {',
      '  void persist(7);',
      '});',
    ),
    errors: [suggest(reportAt('orphanPromise', 4, 3), [])],
    output: null,
  },
];

// Without type information (oxlint, ESLint without a program) every typed source stays silent.
const silent: ValidCase[] = [
  ...valid,
  ...typedValid,
  ...typedInvalid.map((entry): ValidCase => ({
    name: `${entry.name ?? entry.code} (no type information)`,
    code: entry.code,
  })),
];

runRuleCases(
  'no-orphan-promise',
  noOrphanPromiseRule,
  { valid: silent, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'no-orphan-promise (typed)',
  noOrphanPromiseRule,
  { valid: typedValid, invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
