/*
# Feature: yagni-effect/no-effect-import (packages/lint, src/rules/no-effect-import.ts)

Task T-789 (phase 3 re-plan, REPLAN §3.3 row 50). Catalogue row: #50 `no-effect-import` (proposed, QG-03; CK-01 and MR-01 of the migration plan), severity error, needs syntax, fix none, letter M. Part of the preset `migrate-from-effect`: "done" means zero findings (QG-03.3), and `better-effect check` reuses the rule (CK-01). Rule name in configs: `@better-effect/no-effect-import` (until PT-01 the prefix is `yagni-effect/`). Unit tests are generated from this BDD description.

Check-only rule: it finds every way a file can still pull in Effect and never rewrites (the rewrite is the `migrate-*` rules and the codemod). It is separate from `migrate-imports`, which rewrites static declarations; this rule additionally sees dynamic `import()`, `require`, `export ... from`, type-position `import()` and registry specifiers.

Message id and text (catalogue, "what is wrong. Fix: how"):
- `effectImport`: "This file still imports Effect (`effect`, `@effect/*`). Fix: run the migration codemod, or rewrite it with the Effect to better-effect table in the agent guide." Data `{ source }` (the specifier as written). Reported on the string literal that holds the specifier, one report per specifier, in source order.

Rule contract:
- A specifier is Effect when it equals `effect`, starts with `effect/`, starts with `@effect/`, or is a registry form of those: `npm:effect`, `npm:effect@<range>`, `npm:effect@<range>/<subpath>`, `npm:@effect/<name>[@<range>][/<subpath>]`, `jsr:@effect/<name>[@<range>][/<subpath>]`. Nothing else is Effect: look-alikes (`effect-ts-utils`, `@effects/x`, `side-effect`, `better-effect`, `@better-effect/core`) and relative paths (`./effect`) are not.
- Checked shapes: `import ... from`, `import type ... from`, side-effect `import 'x'`, `export { ... } from`, `export type { ... } from`, `export * from`, `export * as ns from`, `import('x')` and `require('x')` with a string literal or a template literal without substitutions, `typeof import('x')` in type position.
- Dynamic `import(expr)` / `require(expr)` with a non-literal argument cannot be known: no report, never a crash.
- Option `aliases` (string array, default exported constant `DEFAULT_ALIASES = []`): extra specifiers treated as Effect, each matching itself and `<alias>/<subpath>` (for a tsconfig path alias or a vendored copy).
- Syntax only; `@typed` does not apply. No fix and no suggestion (`@fix:none`): a second run reports the same findings, so the rule is idempotent. Hosts: identical reports and positions in oxlint, ESLint 10 and rslint.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (the source under lint). Positions are 1-based line:column of the specifier literal.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-effect-import` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And the option `aliases` is empty unless a scenario says otherwise
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03 @CK-01
Scenario: static import of `effect` and of a submodule, one report each
  Given the source below
  When the rule runs
  Then it reports `effectImport` at 1:24 with data source `effect`
  And it reports `effectImport` at 2:26 with data source `effect/Schedule`
  And no fix is offered
```
```ts
import { Effect } from 'effect';
import { Schedule } from 'effect/Schedule';
export const keep = [Effect, Schedule];
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03
Scenario: a side-effect import of effect is reported
  Given the source below
  When the rule runs
  Then it reports `effectImport` at 1:8
```
```ts
import 'effect';
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03
Scenario: a type-only import is still an import of Effect
  Given the source below
  When the rule runs
  Then it reports `effectImport` at 1:29 with data source `effect`
```
```ts
import type { Effect } from 'effect';
export type Job = Effect<string>;
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03 @CK-01
Scenario: an `@effect/*` package import is reported
  Given the source below
  When the rule runs
  Then it reports `effectImport` at 1:28 with data source `@effect/platform`
```
```ts
import { HttpClient } from '@effect/platform';
export const c = HttpClient;
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03
Scenario: re-exports from Effect packages are reported
  Given the source below
  When the rule runs
  Then it reports `effectImport` at 1:19 with data source `@effect/platform`
  And it reports `effectImport` at 2:15 with data source `effect`
  And it reports `effectImport` at 3:20 with data source `effect`
  And it reports `effectImport` at 4:24 with data source `effect`
```
```ts
export { x } from '@effect/platform';
export * from 'effect';
export * as E from 'effect';
export type { T } from 'effect';
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03 @CK-01
Scenario: dynamic `import()` and `require()` with literal arguments are reported
  Given the source below
  When the rule runs
  Then it reports `effectImport` at 2:31 with data source `effect`
  And it reports `effectImport` at 3:21 with data source `@effect/sql`
  And it reports `effectImport` at 4:31 for the template literal without substitutions
```
```ts
declare const require: (id: string) => unknown;
export const m = await import('effect');
const sql = require('@effect/sql');
export const t = await import(`effect`);
export const keep = [sql];
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03
Scenario: a type-position `import()` is reported
  Given the source below
  When the rule runs
  Then it reports `effectImport` at 1:24 with data source `effect`
```
```ts
type E = typeof import('effect');
export type { E };
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03
Scenario: valid, a dynamic import or require with a non-literal argument cannot be known
  Given the source below
  When the rule runs
  Then it reports nothing and does not crash
```
```ts
declare const require: (id: string) => unknown;
const name = 'effect';
export const a = await import(name);
export const b = await import(`effect/${name}`);
export const c = require(name);
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03 @MG-01
Scenario: registry specifiers `npm:` and `jsr:` are reported
  Given the source below
  When the rule runs
  Then it reports `effectImport` at 1:24 with data source `npm:effect@4`
  And it reports `effectImport` at 2:19 with data source `jsr:@effect/x`
  And it reports `effectImport` at 3:19 with data source `npm:@effect/platform@4/foo`
```
```ts
import { Effect } from 'npm:effect@4';
import { x } from 'jsr:@effect/x';
import { y } from 'npm:@effect/platform@4/foo';
export const keep = [Effect, x, y];
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03
Scenario: an alias from the option `aliases` is reported, with and without a subpath
  Given the option `{ aliases: ['@/vendor/effect'] }` and the source below
  When the rule runs
  Then it reports `effectImport` at 1:24 with data source `@/vendor/effect`
  And it reports `effectImport` at 2:26 with data source `@/vendor/effect/Schedule`
  And `@/vendor/effects` at line 3 is not reported
```
```ts
import { Effect } from '@/vendor/effect';
import { Schedule } from '@/vendor/effect/Schedule';
import { other } from '@/vendor/effects';
export const keep = [Effect, Schedule, other];
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03
Scenario: valid, look-alike packages and relative paths are not Effect
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { a } from 'effect-ts-utils';
import { b } from '@effects/x';
import { c } from 'side-effect';
import { d } from 'better-effect';
import { op } from '@better-effect/core';
import { e } from './effect';
export const keep = [a, b, c, d, op, e];
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03
Scenario: valid, a file without any import produces no report
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
export const one = 1;
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03 @CK-01
Scenario: several Effect specifiers in one file give one report each, in source order
  Given the source below
  When the rule runs
  Then it reports three `effectImport` diagnostics, ordered by position: 1:22, 2:24, 3:24
```
```ts
import { pipe } from 'effect';
import { Option } from 'effect/Option';
import { Stream } from '@effect/stream';
export const keep = [pipe, Option, Stream];
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03
Scenario: same report in all hosts
  Given the source of the scenario "static import of `effect` and of a submodule"
  When the rule runs
  Then the rule runs in oxlint, ESLint 10 and rslint
  And every host reports the same two `effectImport` diagnostics with the same positions, data and message text
  And no host offers a fix or a suggestion
```

```gherkin
@rule:no-effect-import @phase3 @catalogue:50 @fix:none @QG-03
Scenario: idempotent, a second pass changes nothing
  Given the source of the scenario "static import of `effect` and of a submodule"
  When the rule runs
  Then the rule runs twice on the unchanged text
  And both passes give the same diagnostics, and no output is produced
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noEffectImportRule } from '../../src/rules/no-effect-import.ts';

// The rule is check-only: no fix and no suggestion, so every invalid case has `output: null` and no
// `suggestions` key. It is syntax-only, so there is no typed table. Each report carries the specifier as written.
const lines = (...rows: string[]): string => rows.join('\n');
const src = (source: string, line: number, column: number): ExpectedReport =>
  reportAt('effectImport', line, column, { source });

const valid: ValidCase[] = [
  {
    name: '[no-effect-import] valid, a dynamic import or require with a non-literal argument cannot be known',
    code: lines(
      'declare const require: (id: string) => unknown;',
      "const name = 'effect';",
      'export const a = await import(name);',
      'export const b = await import(`effect/${name}`);',
      'export const c = require(name);',
    ),
  },
  {
    name: '[no-effect-import] valid, look-alike packages and relative paths are not Effect',
    code: lines(
      "import { a } from 'effect-ts-utils';",
      "import { b } from '@effects/x';",
      "import { c } from 'side-effect';",
      "import { d } from 'better-effect';",
      "import { op } from '@better-effect/core';",
      "import { e } from './effect';",
      'export const keep = [a, b, c, d, op, e];',
    ),
  },
  {
    name: '[no-effect-import] valid, a file without any import produces no report',
    code: 'export const one = 1;',
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-effect-import] static import of `effect` and of a submodule, one report each',
    code: lines(
      "import { Effect } from 'effect';",
      "import { Schedule } from 'effect/Schedule';",
      'export const keep = [Effect, Schedule];',
    ),
    errors: [src('effect', 1, 24), src('effect/Schedule', 2, 26)],
    output: null,
  },
  {
    name: '[no-effect-import] a side-effect import of effect is reported',
    code: "import 'effect';",
    errors: [src('effect', 1, 8)],
    output: null,
  },
  {
    name: '[no-effect-import] a type-only import is still an import of Effect',
    code: lines("import type { Effect } from 'effect';", 'export type Job = Effect<string>;'),
    errors: [src('effect', 1, 29)],
    output: null,
  },
  {
    name: '[no-effect-import] an `@effect/*` package import is reported',
    code: lines("import { HttpClient } from '@effect/platform';", 'export const c = HttpClient;'),
    errors: [src('@effect/platform', 1, 28)],
    output: null,
  },
  {
    name: '[no-effect-import] re-exports from Effect packages are reported',
    code: lines(
      "export { x } from '@effect/platform';",
      "export * from 'effect';",
      "export * as E from 'effect';",
      "export type { T } from 'effect';",
    ),
    errors: [
      src('@effect/platform', 1, 19),
      src('effect', 2, 15),
      src('effect', 3, 20),
      src('effect', 4, 24),
    ],
    output: null,
  },
  {
    name: '[no-effect-import] dynamic `import()` and `require()` with literal arguments are reported',
    code: lines(
      'declare const require: (id: string) => unknown;',
      "export const m = await import('effect');",
      "const sql = require('@effect/sql');",
      'export const t = await import(`effect`);',
      'export const keep = [sql];',
    ),
    errors: [src('effect', 2, 31), src('@effect/sql', 3, 21), src('effect', 4, 31)],
    output: null,
  },
  {
    name: '[no-effect-import] a type-position `import()` is reported',
    code: lines("type E = typeof import('effect');", 'export type { E };'),
    errors: [src('effect', 1, 24)],
    output: null,
  },
  {
    name: '[no-effect-import] registry specifiers `npm:` and `jsr:` are reported',
    code: lines(
      "import { Effect } from 'npm:effect@4';",
      "import { x } from 'jsr:@effect/x';",
      "import { y } from 'npm:@effect/platform@4/foo';",
      'export const keep = [Effect, x, y];',
    ),
    errors: [
      src('npm:effect@4', 1, 24),
      src('jsr:@effect/x', 2, 19),
      src('npm:@effect/platform@4/foo', 3, 19),
    ],
    output: null,
  },
  {
    name: '[no-effect-import] an alias from the option `aliases` is reported, with and without a subpath',
    code: lines(
      "import { Effect } from '@/vendor/effect';",
      "import { Schedule } from '@/vendor/effect/Schedule';",
      "import { other } from '@/vendor/effects';",
      'export const keep = [Effect, Schedule, other];',
    ),
    options: [{ aliases: ['@/vendor/effect'] }],
    errors: [src('@/vendor/effect', 1, 24), src('@/vendor/effect/Schedule', 2, 26)],
    output: null,
  },
  {
    name: '[no-effect-import] several Effect specifiers in one file give one report each, in source order',
    code: lines(
      "import { pipe } from 'effect';",
      "import { Option } from 'effect/Option';",
      "import { Stream } from '@effect/stream';",
      'export const keep = [pipe, Option, Stream];',
    ),
    errors: [src('effect', 1, 22), src('effect/Option', 2, 24), src('@effect/stream', 3, 24)],
    output: null,
  },
];

runRuleCases(
  'no-effect-import',
  noEffectImportRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
