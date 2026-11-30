/*
# Feature: no-ignored-outcome (packages/lint, src/rules/no-ignored-outcome.ts)

Task T-934 (lint backlog batch C, REPLAN-lint-backlog-2026-11-30). Catalogue row #11 `no-ignored-outcome` (QG-10 G6, DL-27, S-core-12, S-core-16), severity warn, needs syntax-subset, fix suggestion, engine L1, preset R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/no-ignored-outcome`. Q-LT-13 (error for `run` results?) stays open: the rule stays at warn. Unit tests are generated from this BDD description.

`run` never throws (DL-27): it resolves one of four outcomes told apart by `kind` (`ok`, `failure`, `defect`, `aborted`). A result that is awaited and then dropped, or stored and never looked at, loses the failure with no signal. The same holds for the outcome an op body gets from `use(settle(x))`. The rule finds those dropped or unchecked outcomes. It has no autofix; in test files it offers one editor suggestion.

Rule contract:
- Message `ignoredOutcome` (report): "The result of `run` or `settle` is dropped or never checked on `kind`, so a failure, an abort or a defect is lost. Fix: check `kind`, pass the result to `unwrap` or another function, or in a test wrap it in `expectOk`."
- Message `expectOk` (suggestion): "A test drops the result of `run` or `settle`. Fix: wrap the awaited call in `expectOk(...)`."
- Check: the check is on `kind` (or `unwrap` at an edge); `r.ok` is not a check, the run result has no `ok` member at run time (DL-62, T-1137).
- Options: none (schema is an empty array: `[]`).
- Recognised outcome producers: `run` imported from `@better-effect/core` (alias aware), and `use(settle(x))` / `ctx.use(settle(x))` inside an op body where `settle` is imported from `@better-effect/core` (alias aware). Anything else (a `run` of another package, a local function named `run`) is not judged.
- Shape 1, dropped: an expression statement whose expression is `await <producer>`. Reported on the await expression (without the trailing semicolon).
- Shape 2, unchecked: `const r = await <producer>` (or `let`) where the binding is never used as a checked value. Reported on the declarator (`r = await run(...)`). The binding counts as checked when at least one reference of `r` is: the object of a member access that reads `kind` (`r.kind`, `r['kind']`); passed as a call argument; returned or thrown; the right side of an assignment or an initialiser; an element or property value of an array or object literal; spread; or the operand of `await`/`yield`. A reference that reads any other member (`r.value`, `'value' in r`) or sits in a bare expression statement does not count. A destructuring declaration `const { ... } = await <producer>` is checked only when the pattern names `kind`.
- Not judged here: a producer call that is not awaited (`run(job, {});` is `no-floating-op`), a call that is the argument of another call (`unwrap(await run(...))`, `expectOk(await run(...))`, `handle(await run(...))`), a returned or assigned await.
- Suggestion `expectOk`: offered only when the file is a test file (kit `isTestFile`: `*.test.*`, `*.spec.*`, or under `test/` or `__tests__/`), `expectOk` is imported from `@better-effect/test` (binding name as imported, alias aware), and the report is shape 1. The suggestion wraps the await expression: `expectOk(await run(job, {}));`. Shape 2 never gets a suggestion (it would change the type of the binding).
- Same diagnostics and positions in oxlint, ESLint 10 and rslint; no type information is needed.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the suggested output when a suggestion applies). Positions are 1-based line:column of the reported node; `covering "text"` names the text the node starts with.

Background:
```gherkin
Background:
  Given the rule `@better-effect/no-ignored-outcome` is enabled at severity warn
  And the file under lint is `src/sample.ts` unless a scenario names another
  And the host is any of oxlint, ESLint 10 or rslint
  And no type information is used
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
Scenario: an awaited `run` whose result is dropped is reported
  Given the source below
  When the rule runs
  Then it reports `ignoredOutcome` at 4:3 covering "await run(job, {})"
  And no suggestion is offered, because the file is not a test file
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
export async function main(): Promise<void> {
  await run(job, {});
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
Scenario: a dropped `await use(settle(x))` inside an op body is reported
  Given the source below
  When the rule runs
  Then it reports `ignoredOutcome` at 4:3 covering "await use(settle(sub))"
```
```ts
import { op, settle } from '@better-effect/core';
const sub = op()(async () => 1);
export const main = op()(async ({ use }) => {
  await use(settle(sub));
});
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10
Scenario: the same through the context identifier and an aliased `settle`
  Given the source below
  When the rule runs
  Then it reports `ignoredOutcome` at 4:3 covering "await ctx.use(settled(sub))"
```
```ts
import { op, settle as settled } from '@better-effect/core';
const sub = op()(async () => 1);
export const main = op()(async (ctx) => {
  await ctx.use(settled(sub));
});
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
Scenario: an aliased `run` is recognised
  Given the source below
  When the rule runs
  Then it reports `ignoredOutcome` at 4:3 covering "await exec(job, {})"
```
```ts
import { op, run as exec } from '@better-effect/core';
const job = op()(async () => 1);
export async function main(): Promise<void> {
  await exec(job, {});
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
Scenario: a result that is stored and then read without looking at `kind` is reported on the declarator
  Given the source below
  When the rule runs
  Then it reports `ignoredOutcome` at 6:9 covering "r = await run(job, {})"
  And it does not report the `if` line, which reads `value` through `in` but never `kind`
```
```ts
import { op, run } from '@better-effect/core';
declare function log(value: unknown): void;
const job = op()(async () => 1);
export async function main(): Promise<void> {
  log('start');
  const r = await run(job, {});
  if ('value' in r) log(r.value);
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
Scenario: a stored result that is never read is reported on the declarator
  Given the source below
  When the rule runs
  Then it reports `ignoredOutcome` at 5:9 covering "outcome = await run(job, {})"
```
```ts
import { op, run } from '@better-effect/core';
declare function log(value: unknown): void;
const job = op()(async () => 1);
export async function main(): Promise<void> {
  const outcome = await run(job, {});
  log('done');
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
Scenario: a destructuring that does not name `kind` is reported on the declarator
  Given the source below
  When the rule runs
  Then it reports `ignoredOutcome` at 5:9 covering "{ value } = await run(job, {})"
```
```ts
import { op, run } from '@better-effect/core';
declare function log(value: unknown): void;
const job = op()(async () => 1);
export async function main(): Promise<void> {
  const { value } = await run(job, {});
  log(value);
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
Scenario: valid, results that are branched on `kind` are accepted
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
export async function viaSwitch(): Promise<number> {
  const r = await run(job, {});
  switch (r.kind) {
    case 'ok':
      return r.value;
    default:
      return 0;
  }
}
export async function viaIf(): Promise<void> {
  const r = await run(job, {});
  if (r.kind !== 'ok') throw r.kind === 'failure' ? r.error : r.kind === 'defect' ? r.defect : r.reason;
}
export async function viaPattern(): Promise<string> {
  const { kind } = await run(job, {});
  return kind;
}
export async function viaIndex(): Promise<string> {
  const r = await run(job, {});
  return r['kind'];
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
Scenario: valid, results that are returned, passed on or stored elsewhere are accepted
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, run } from '@better-effect/core';
declare function handle(result: unknown): void;
const job = op()(async () => 1);
const kept: unknown[] = [];
export async function returned() {
  const r = await run(job, {});
  return r;
}
export async function passed(): Promise<void> {
  const r = await run(job, {});
  handle(r);
}
export async function stored(): Promise<void> {
  const r = await run(job, {});
  kept.push({ r });
}
export async function direct() {
  return await run(job, {});
}
export async function inline(): Promise<void> {
  handle(await run(job, {}));
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-62
Scenario: valid, an edge helper consumes the result
  Given the source below
  When the rule runs
  Then it reports nothing, because `unwrap` (DL-62) and `expectOk` take the outcome as their argument
```
```ts
import { op, run, unwrap } from '@better-effect/core';
import { expectOk } from '@better-effect/test';
const job = op()(async () => 1);
export async function edge(): Promise<number> {
  return unwrap(await run(job, {}));
}
export async function check(): Promise<void> {
  expectOk(await run(job, {}));
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-15
Scenario: valid, a call that is not awaited belongs to `no-floating-op`
  Given the source below
  When the rule runs
  Then it reports nothing from this rule
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 1);
export async function main() {
  run(job, {});
  const pending = run(job, {});
  return pending;
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10
Scenario: valid, a `run` that is not the core runner is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { run } from './runner';
declare function settle(job: unknown): Promise<void>;
export async function main(): Promise<void> {
  await run('job');
  await settle('job');
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:suggest @QG-10 @DL-27 @S-core-12
Scenario: in a test file with `expectOk` imported the report carries the suggestion `expectOk`
  Given the file under lint is `src/sample.test.ts` and the source below
  When the rule runs
  Then it reports `ignoredOutcome` at 6:3 covering "await run(job, {})"
  And it offers suggestion `expectOk` and no autofix
  And applying the suggestion gives the second block
```
```ts
import { op, run } from '@better-effect/core';
import { expectOk } from '@better-effect/test';
const job = op()(async () => 1);
export async function check(): Promise<void> {
  expectOk(await run(job, {}));
  await run(job, {});
}
```
```ts
import { op, run } from '@better-effect/core';
import { expectOk } from '@better-effect/test';
const job = op()(async () => 1);
export async function check(): Promise<void> {
  expectOk(await run(job, {}));
  expectOk(await run(job, {}));
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @S-core-16
Scenario: in a test file without the `expectOk` import no suggestion is offered
  Given the file under lint is `src/sample.test.ts` and the source below
  When the rule runs
  Then it reports `ignoredOutcome` at 4:3 covering "await run(job, {})"
  And no suggestion is offered
```
```ts
import { op, run } from '@better-effect/core';
const job = op()(async () => 2);
export async function check(): Promise<void> {
  await run(job, {});
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @S-core-16
Scenario: in a test file an unchecked declarator gets no suggestion even with `expectOk` imported
  Given the file under lint is `src/sample.test.ts` and the source below
  When the rule runs
  Then it reports `ignoredOutcome` at 5:9 covering "r = await run(job, {})"
  And no suggestion is offered, because wrapping the call would change the type of `r`
```
```ts
import { op, run } from '@better-effect/core';
import { expectOk } from '@better-effect/test';
const job = op()(async () => 3);
export async function check(): Promise<void> {
  const r = await run(job, {});
  expectOk(await run(job, {}));
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `ignoredOutcome` at 4:3 covering "await run(task, deps)" with the same message text
```
```ts
import { op, run } from '@better-effect/core';
const task = op()(async () => 'x');
export async function main(deps: object): Promise<void> {
  await run(task, deps);
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:suggest @QG-10
Scenario: the suggested output is clean (second pass)
  Given the output of the scenario "in a test file with `expectOk` imported the report carries the suggestion `expectOk`" written to `src/sample.test.ts` with a final line that is a different job
  When the rule runs again
  Then it reports nothing
```
```ts
import { op, run } from '@better-effect/core';
import { expectOk } from '@better-effect/test';
const other = op()(async () => 4);
export async function check(): Promise<void> {
  expectOk(await run(other, {}));
  expectOk(await run(other, {}));
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @DL-62 @T-1137
Scenario: a stored result that is only read through `.ok` is reported on the declarator
  Given the source below
  When the rule runs
  Then it reports `ignoredOutcome` at 5:9 covering "r = await run(job, {})", because `.ok` is not a member of the run result and is not a check
```
```ts
import { op, run } from '@better-effect/core';
declare function log(value: unknown): void;
const job = op()(async () => 1);
export async function main(): Promise<void> {
  const r = await run(job, {});
  if (r.ok) log('fine');
}
```

```gherkin
@rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @DL-62 @T-1137
Scenario: valid, a stored result handed to `unwrap` is accepted
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, run, unwrap } from '@better-effect/core';
const job = op()(async () => 1);
export async function edge(): Promise<number> {
  const r = await run(job, {});
  return unwrap(r);
}
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { noIgnoredOutcomeRule } from '../../src/rules/no-ignored-outcome.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const TEST_FILE = 'src/sample.test.ts';
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @DL-62 @T-1137
  {
    name: '[no-ignored-outcome] valid, a stored result handed to unwrap is accepted',
    code: lines(
      "import { op, run, unwrap } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function edge(): Promise<number> {',
      '  const r = await run(job, {});',
      '  return unwrap(r);',
      '}',
    ),
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] valid, results that are branched on kind are accepted',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function viaSwitch(): Promise<number> {',
      '  const r = await run(job, {});',
      '  switch (r.kind) {',
      "    case 'ok':",
      '      return r.value;',
      '    default:',
      '      return 0;',
      '  }',
      '}',
      'export async function viaIf(): Promise<void> {',
      '  const r = await run(job, {});',
      "  if (r.kind !== 'ok') throw r.kind === 'failure' ? r.error : r.kind === 'defect' ? r.defect : r.reason;",
      '}',
      'export async function viaPattern(): Promise<string> {',
      '  const { kind } = await run(job, {});',
      '  return kind;',
      '}',
      'export async function viaIndex(): Promise<string> {',
      '  const r = await run(job, {});',
      "  return r['kind'];",
      '}',
    ),
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] valid, results that are returned, passed on or stored elsewhere are accepted',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare function handle(result: unknown): void;',
      'const job = op()(async () => 1);',
      'const kept: unknown[] = [];',
      'export async function returned() {',
      '  const r = await run(job, {});',
      '  return r;',
      '}',
      'export async function passed(): Promise<void> {',
      '  const r = await run(job, {});',
      '  handle(r);',
      '}',
      'export async function stored(): Promise<void> {',
      '  const r = await run(job, {});',
      '  kept.push({ r });',
      '}',
      'export async function direct() {',
      '  return await run(job, {});',
      '}',
      'export async function inline(): Promise<void> {',
      '  handle(await run(job, {}));',
      '}',
    ),
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-62
  {
    name: '[no-ignored-outcome] valid, an edge helper consumes the result',
    code: lines(
      "import { op, run, unwrap } from '@better-effect/core';",
      "import { expectOk } from '@better-effect/test';",
      'const job = op()(async () => 1);',
      'export async function edge(): Promise<number> {',
      '  return unwrap(await run(job, {}));',
      '}',
      'export async function check(): Promise<void> {',
      '  expectOk(await run(job, {}));',
      '}',
    ),
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-15
  {
    name: '[no-ignored-outcome] valid, a call that is not awaited belongs to no-floating-op',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main() {',
      '  run(job, {});',
      '  const pending = run(job, {});',
      '  return pending;',
      '}',
    ),
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10
  {
    name: '[no-ignored-outcome] valid, a run that is not the core runner is not judged',
    code: lines(
      "import { run } from './runner';",
      'declare function settle(job: unknown): Promise<void>;',
      'export async function main(): Promise<void> {',
      "  await run('job');",
      "  await settle('job');",
      '}',
    ),
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:suggest @QG-10
  {
    name: '[no-ignored-outcome] the suggested output is clean (second pass)',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      "import { expectOk } from '@better-effect/test';",
      'const other = op()(async () => 4);',
      'export async function check(): Promise<void> {',
      '  expectOk(await run(other, {}));',
      '  expectOk(await run(other, {}));',
      '}',
    ),
    filename: TEST_FILE,
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @DL-62 @T-1137
  {
    name: '[no-ignored-outcome] a result read only through .ok is reported on the declarator',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare function log(value: unknown): void;',
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  const r = await run(job, {});',
      "  if (r.ok) log('fine');",
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 5, 9)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] an awaited run whose result is dropped is reported',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  await run(job, {});',
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 4, 3)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] a dropped await use(settle(x)) inside an op body is reported',
    code: lines(
      "import { op, settle } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  await use(settle(sub));',
      '});',
    ),
    errors: [reportAt('ignoredOutcome', 4, 3)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10
  {
    name: '[no-ignored-outcome] the same through the context identifier and an aliased settle',
    code: lines(
      "import { op, settle as settled } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async (ctx) => {',
      '  await ctx.use(settled(sub));',
      '});',
    ),
    errors: [reportAt('ignoredOutcome', 4, 3)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] an aliased run is recognised',
    code: lines(
      "import { op, run as exec } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  await exec(job, {});',
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 4, 3)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] a result that is stored and then read without looking at kind is reported on the declarator',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare function log(value: unknown): void;',
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      "  log('start');",
      '  const r = await run(job, {});',
      "  if ('value' in r) log(r.value);",
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 6, 9)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] a stored result that is never read is reported on the declarator',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare function log(value: unknown): void;',
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  const outcome = await run(job, {});',
      "  log('done');",
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 5, 9)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] a destructuring that does not name kind is reported on the declarator',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare function log(value: unknown): void;',
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  const { value } = await run(job, {});',
      '  log(value);',
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 5, 9)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:suggest @QG-10 @DL-27 @S-core-12
  {
    name: '[no-ignored-outcome] in a test file with expectOk imported the report carries the suggestion expectOk',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      "import { expectOk } from '@better-effect/test';",
      'const job = op()(async () => 1);',
      'export async function check(): Promise<void> {',
      '  expectOk(await run(job, {}));',
      '  await run(job, {});',
      '}',
    ),
    filename: TEST_FILE,
    errors: [
      suggest(reportAt('ignoredOutcome', 6, 3), [
        {
          messageId: 'expectOk',
          output: lines(
            "import { op, run } from '@better-effect/core';",
            "import { expectOk } from '@better-effect/test';",
            'const job = op()(async () => 1);',
            'export async function check(): Promise<void> {',
            '  expectOk(await run(job, {}));',
            '  expectOk(await run(job, {}));',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @S-core-16
  {
    name: '[no-ignored-outcome] in a test file without the expectOk import no suggestion is offered',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 2);',
      'export async function check(): Promise<void> {',
      '  await run(job, {});',
      '}',
    ),
    filename: TEST_FILE,
    errors: [suggest(reportAt('ignoredOutcome', 4, 3), [])],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @S-core-16
  {
    name: '[no-ignored-outcome] in a test file an unchecked declarator gets no suggestion even with expectOk imported',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      "import { expectOk } from '@better-effect/test';",
      'const job = op()(async () => 3);',
      'export async function check(): Promise<void> {',
      '  const r = await run(job, {});',
      '  expectOk(await run(job, {}));',
      '}',
    ),
    filename: TEST_FILE,
    errors: [suggest(reportAt('ignoredOutcome', 5, 9), [])],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] same output in all hosts',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      "const task = op()(async () => 'x');",
      'export async function main(deps: object): Promise<void> {',
      '  await run(task, deps);',
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 4, 3)],
    output: null,
  },
];

runRuleCases(
  'no-ignored-outcome',
  noIgnoredOutcomeRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-ignored-outcome options', () => {
  it('[no-ignored-outcome] accepts no options', () => {
    expect(acceptsOptions('no-ignored-outcome', noIgnoredOutcomeRule, [])).toBe(true);
  });
  it('[no-ignored-outcome] rejects any option value, the schema is empty', () => {
    expect(acceptsOptions('no-ignored-outcome', noIgnoredOutcomeRule, [{ strict: true }])).toBe(
      false,
    );
  });
});
