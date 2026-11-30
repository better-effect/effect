/*
# Feature: unwrap-at-edges (packages/lint, src/rules/unwrap-at-edges.ts)

Task T-936 (lint backlog batch C, REPLAN-lint-backlog-2026-11-30). Not in the 55-rule plan: it comes from D1 DL-62 and DV-36 (QG-11), so there is no plan row; the catalogue row (written by T-991) is `unwrap-at-edges`, severity error, needs syntax-subset, fix none, engine L1, preset none (marked ⚑: built and registered, in no preset until the user decides, LB-02). Rule name in configs: `@better-effect/unwrap-at-edges`. Unit tests are generated from this BDD description.

DL-62: the core helper `unwrap(result)` returns the value of an `ok` result or throws the failure as a proper error. It exists for edges (a query library's fetch function, a framework handler, a script), where a rejecting call is what the caller wants. Inside an op, a thrown failure is turned into a defect, which loses the typed failure; there the failure must flow through `use`. Core has no `unwrap` export yet: the rule is built by import name and stays silent until the API ships (the same approach as T-805 and T-811).

Rule contract:
- Message `unwrapInOp` (report): "`unwrap` throws the failure as an error, and inside an op that throw becomes a defect instead of a typed failure. Fix: keep `unwrap` for edges such as handlers, scripts and the `airlocks` directory, and let an op pass the failure on with `use`."
- Options: `edgeDirs: string[]` (default `DEFAULT_EDGE_DIRS = ['airlocks']`): a file is an edge module when one of its directory names (path segments before the file name) equals an entry. Schema: an object with the optional property `edgeDirs`, an array of non-empty strings, no other properties.
- Recognised call: `unwrap(...)` where `unwrap` is imported from `@better-effect/core` (alias aware). An `unwrap` from any other package, or a local function of that name, is not judged.
- Reported on the call expression, covering `unwrap(` up to the closing parenthesis, when the call sits inside an op body (the function given to `op(...)(...)`, including any callback nested in it) or inside an airlock callback (`airlock(...)(callback)`), and the file is not an edge module and not a test file (kit `isTestFile`).
- Exempt: files under an edge directory (the rule never reports there, even inside an op body); test files; any `unwrap` call outside an op body or airlock callback (plain handlers, scripts and exported functions are edges).
- Same diagnostics and positions in oxlint, ESLint 10 and rslint; no type information; no fix (the right replacement depends on the failure handling the author wants).

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source). Positions are 1-based line:column of the reported node; `covering "text"` names the text the node starts with.

Background:
```gherkin
Background:
  Given the rule `@better-effect/unwrap-at-edges` is enabled at severity error
  And the file under lint is `src/sample.ts` unless a scenario names another
  And the option `edgeDirs` has its default unless a scenario sets it
  And the host is any of oxlint, ESLint 10 or rslint
```

```gherkin
@rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62 @DV-36 @⚑LB-02
Scenario: `unwrap(await use(settle(x)))` inside an op body is reported
  Given the source below
  When the rule runs
  Then it reports `unwrapInOp` at 4:10 covering "unwrap(await use(settle(sub)))"
```
```ts
import { op, settle, unwrap } from '@better-effect/core';
const sub = op()(async () => 1);
export const main = op()(async ({ use }) => {
  return unwrap(await use(settle(sub)));
});
```

```gherkin
@rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
Scenario: an `unwrap` in a callback nested inside an op body is reported
  Given the source below
  When the rule runs
  Then it reports `unwrapInOp` at 5:27 covering "unwrap(r)"
```
```ts
import { op, unwrap } from '@better-effect/core';
declare const results: ReadonlyArray<{ kind: 'ok'; value: number }>;
export const main = op()(async () => {
  const items = results;
  return items.map((r) => unwrap(r));
});
```

```gherkin
@rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
Scenario: an aliased `unwrap` is recognised
  Given the source below
  When the rule runs
  Then it reports `unwrapInOp` at 4:10 covering "take(await ctx.use(sub))"
```
```ts
import { op, unwrap as take } from '@better-effect/core';
const sub = op()(async () => 1);
export const main = op()(async (ctx) => {
  return take(await ctx.use(sub));
});
```

```gherkin
@rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62 @DL-16
Scenario: an `unwrap` in an airlock callback outside an edge directory is reported
  Given the file under lint is `src/clients/payments.ts` and the source below
  When the rule runs
  Then it reports `unwrapInOp` at 5:18 covering "unwrap(r)"
```
```ts
import { airlock, unwrap } from '@better-effect/core';
declare const ledger: { readonly last: { kind: 'ok'; value: number } };
const guard = airlock({ classify: () => 'defect' });
export const lastValue = guard(async () => {
  return ((r) => unwrap(r))(ledger.last);
});
```

```gherkin
@rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
Scenario: valid, an exported handler function is an edge
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, run, unwrap } from '@better-effect/core';
const job = op()(async () => 1);
export async function handler(): Promise<number> {
  return unwrap(await run(job, {}));
}
export const fetcher = async (): Promise<number> => unwrap(await run(job, {}));
```

```gherkin
@rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62 @DL-16
Scenario: valid, a file under `airlocks/` is an edge module even around an op body
  Given the file under lint is `src/airlocks/lambda.ts` and the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, unwrap } from '@better-effect/core';
declare const incoming: { kind: 'ok'; value: number };
export const read = op()(async () => unwrap(incoming));
```

```gherkin
@rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
Scenario: valid, a test file may unwrap anywhere
  Given the file under lint is `src/sample.test.ts` and the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, unwrap } from '@better-effect/core';
declare const known: { kind: 'ok'; value: number };
export const inTest = op()(async () => unwrap(known));
```

```gherkin
@rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
Scenario: valid, an `unwrap` of another library is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
import { unwrap } from 'neverthrow-like';
declare const box: { value: number };
export const main = op()(async () => unwrap(box));
```

```gherkin
@rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
Scenario: valid, a local function named `unwrap` is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
function unwrap(value: number): number {
  return value;
}
export const main = op()(async () => unwrap(2));
```

```gherkin
@rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
Scenario: option `edgeDirs` replaces the default: a custom directory is an edge, `airlocks` no longer is
  Given the option `edgeDirs: ['gateways']` and the file `src/gateways/http.ts` with the first source below
  And the same option with the file `src/airlocks/http.ts` and the second source below
  Then the first file reports nothing
  And the second file reports `unwrapInOp` at 4:10 covering "unwrap(incoming)"
```
```ts
import { op, unwrap } from '@better-effect/core';
declare const incoming: { kind: 'ok'; value: number };
export const read = op()(async () => unwrap(incoming));
```
```ts
import { op, unwrap } from '@better-effect/core';
declare const incoming: { kind: 'ok'; value: number };
export const read = op()(async () => {
  return unwrap(incoming);
});
```

```gherkin
@rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
Scenario: invalid option values are rejected by the schema
  Given the option objects `{ edgeDirs: 'airlocks' }`, `{ edgeDirs: [''] }` and `{ other: true }`
  Then each is rejected, and `{ edgeDirs: ['edges', 'airlocks'] }` and no option are accepted
```

```gherkin
@rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62 @DV-36
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `unwrapInOp` at 4:13 covering "unwrap(await use(settle(other)))" with the same message text
```
```ts
import { op, settle, unwrap } from '@better-effect/core';
const other = op()(async () => 'y');
export const main = op()(async ({ use }) => {
  const v = unwrap(await use(settle(other)));
  return v;
});
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { unwrapAtEdgesRule } from '../../src/rules/unwrap-at-edges.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] valid, an exported handler function is an edge',
    code: lines(
      "import { op, run, unwrap } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function handler(): Promise<number> {',
      '  return unwrap(await run(job, {}));',
      '}',
      'export const fetcher = async (): Promise<number> => unwrap(await run(job, {}));',
    ),
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62 @DL-16
  {
    name: '[unwrap-at-edges] valid, a file under airlocks/ is an edge module even around an op body',
    code: lines(
      "import { op, unwrap } from '@better-effect/core';",
      "declare const incoming: { kind: 'ok'; value: number };",
      'export const read = op()(async () => unwrap(incoming));',
    ),
    filename: 'src/airlocks/lambda.ts',
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] valid, a test file may unwrap anywhere',
    code: lines(
      "import { op, unwrap } from '@better-effect/core';",
      "declare const known: { kind: 'ok'; value: number };",
      'export const inTest = op()(async () => unwrap(known));',
    ),
    filename: 'src/sample.test.ts',
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] valid, an unwrap of another library is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { unwrap } from 'neverthrow-like';",
      'declare const box: { value: number };',
      'export const main = op()(async () => unwrap(box));',
    ),
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] valid, a local function named unwrap is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'function unwrap(value: number): number {',
      '  return value;',
      '}',
      'export const main = op()(async () => unwrap(2));',
    ),
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] option edgeDirs replaces the default: a custom directory is an edge',
    code: lines(
      "import { op, unwrap } from '@better-effect/core';",
      "declare const incoming: { kind: 'ok'; value: number };",
      'export const read = op()(async () => unwrap(incoming));',
    ),
    filename: 'src/gateways/http.ts',
    options: [{ edgeDirs: ['gateways'] }],
  },
];

const invalid: InvalidCase[] = [
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62 @DV-36 @⚑LB-02
  {
    name: '[unwrap-at-edges] unwrap(await use(settle(x))) inside an op body is reported',
    code: lines(
      "import { op, settle, unwrap } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  return unwrap(await use(settle(sub)));',
      '});',
    ),
    errors: [reportAt('unwrapInOp', 4, 10)],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] an unwrap in a callback nested inside an op body is reported',
    code: lines(
      "import { op, unwrap } from '@better-effect/core';",
      "declare const results: ReadonlyArray<{ kind: 'ok'; value: number }>;",
      'export const main = op()(async () => {',
      '  const items = results;',
      '  return items.map((r) => unwrap(r));',
      '});',
    ),
    errors: [reportAt('unwrapInOp', 5, 27)],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] an aliased unwrap is recognised',
    code: lines(
      "import { op, unwrap as take } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async (ctx) => {',
      '  return take(await ctx.use(sub));',
      '});',
    ),
    errors: [reportAt('unwrapInOp', 4, 10)],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62 @DL-16
  {
    name: '[unwrap-at-edges] an unwrap in an airlock callback outside an edge directory is reported',
    code: lines(
      "import { airlock, unwrap } from '@better-effect/core';",
      "declare const ledger: { readonly last: { kind: 'ok'; value: number } };",
      "const guard = airlock({ classify: () => 'defect' });",
      'export const lastValue = guard(async () => {',
      '  return ((r) => unwrap(r))(ledger.last);',
      '});',
    ),
    filename: 'src/clients/payments.ts',
    errors: [reportAt('unwrapInOp', 5, 18)],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] option edgeDirs replaces the default: airlocks no longer is an edge',
    code: lines(
      "import { op, unwrap } from '@better-effect/core';",
      "declare const incoming: { kind: 'ok'; value: number };",
      'export const read = op()(async () => {',
      '  return unwrap(incoming);',
      '});',
    ),
    filename: 'src/airlocks/http.ts',
    options: [{ edgeDirs: ['gateways'] }],
    errors: [reportAt('unwrapInOp', 4, 10)],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62 @DV-36
  {
    name: '[unwrap-at-edges] same output in all hosts',
    code: lines(
      "import { op, settle, unwrap } from '@better-effect/core';",
      "const other = op()(async () => 'y');",
      'export const main = op()(async ({ use }) => {',
      '  const v = unwrap(await use(settle(other)));',
      '  return v;',
      '});',
    ),
    errors: [reportAt('unwrapInOp', 4, 13)],
    output: null,
  },
];

runRuleCases(
  'unwrap-at-edges',
  unwrapAtEdgesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('unwrap-at-edges options', () => {
  it('[unwrap-at-edges] accepts no option and a list of edge directories', () => {
    expect(acceptsOptions('unwrap-at-edges', unwrapAtEdgesRule, [])).toBe(true);
    expect(
      acceptsOptions('unwrap-at-edges', unwrapAtEdgesRule, [{ edgeDirs: ['edges', 'airlocks'] }]),
    ).toBe(true);
  });
  it('[unwrap-at-edges] rejects a string, an empty entry and an unknown property', () => {
    expect(acceptsOptions('unwrap-at-edges', unwrapAtEdgesRule, [{ edgeDirs: 'airlocks' }])).toBe(
      false,
    );
    expect(acceptsOptions('unwrap-at-edges', unwrapAtEdgesRule, [{ edgeDirs: [''] }])).toBe(false);
    expect(acceptsOptions('unwrap-at-edges', unwrapAtEdgesRule, [{ other: true }])).toBe(false);
  });
});
