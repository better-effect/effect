/*
# Feature: yagni-effect/migrate-imports (packages/lint, src/rules/migrate-imports.ts)

Task T-783 (phase 3 re-plan; supersedes T-304/T-305/T-306). Rule kind: migration. Mode: syntax. Fix: automatic for every import declaration; the effect members and modules that no rule can migrate are reported as fallback lines (the 187 generic C08 rows stay a report until per-group rules exist, REPLAN row 1; the check exits 1 for files that use them). Rule name in configs: `@better-effect/migrate-imports`. Guide: `docs/migration/effect-to-better-effect.md`.

This rule is the only owner of import declarations (D-YE-06). Every other migrate rule rewrites expressions and leaves imports alone (exception: a rule may already have written the import of the generated helper it needs, section "Generated modules"); this rule then
1. adds an import for every better-effect name that a rewrite introduced and that has no binding in the file (names and packages come from `KNOWN_NAMES`, generated helpers from `GENERATED_NAMES`, both in `mapping.ts`),
2. removes `effect` / `effect/<Module>` specifiers that have no remaining reference (the whole declaration when it becomes empty),
3. reports the effect members and modules that no rule can migrate, and the retired names that have no import to give.

How to read this file: each scenario is a gherkin block, followed by fenced `ts` blocks in the order named by the steps (`Given the source`, then `Then the output is`). Examples are our own minimal code. Unit tests are generated from this BDD description.

Phase 3 name resolution for an unbound name used as a callee, a type, a heritage or a value:
- 1. `GENERATED_NAMES` first: `UnknownFailure` from `airlocks/unknown.ts`, `flip` from `src/migrated/flip.ts`, `parseDurationMs` from `src/migrated/duration.ts`, `consoleLogger` and the type `MigratedLogger` from `src/migrated/log.ts`. The specifier is relative to the linted file (kit `relativeModuleSpecifier`); its extension follows the MAJORITY style of the file's own relative imports (`.ts`, `.js` or none); a file with no relative import evidence gets `.ts` (the repository convention, kit `generatedImportStyle`).
- 2. `KNOWN_NAMES`, routed to a package. Core: `op run airlock NamedError TimeoutLimitError map mapError tap orElse recover provide settle asResult shield scope all allSettled race any timeout idempotent resource ok err DEFAULT_RELEASE_DEADLINE_MS`; core types: `Op AnyOp ValueOf ErrorOf Deps ReturnedDeps Result RunContext Clock`. Schedule: `retry repeat exponential`. Cache: `memo`. Wire: `wire`. Test: `fakeClock fakeDeps expectOk expectFailure`. Context members of an op body (`use`, `fail`, `deps`, `signal`, `now`, `sleep`) are bindings, never imports. Retired and never imported: `runOrThrow`, `fromPromise`, `OpFailure`, `Outcome` (DL-62: one `Result` type, read by `kind`), `lazy` (the router's `lazy(() => wire(...))` wrapper is gone, C-WIRE); an unbound use of one is reported `retiredName`.
- Import style (PT-19, DV-31, DL-30; the question is open, so the DEFAULT is separate packages until the umbrella package exists): rule option `importStyle: 'packages' | 'kit'`, default `packages`. `kit` imports the same names from `@better-effect/kit` (core) and `@better-effect/kit/<subpath>` (`schedule`, `cache`, `wire`, `test`). A file that already has a declaration for a package in either spelling gets the name merged into that declaration, so a file never mixes styles. Generated-module imports are not affected by the option.

Message ids and texts (what is wrong, then Fix; guide anchors in parentheses):
- `autoAddImport` (fix: auto): "A better-effect name is used without an import. Fix: import it from its package." Data `{ name, source }`.
- `autoRemoveSpecifier` (fix: auto): "This effect import has no references left. Fix: delete the specifier." Data `{ name }`.
- `fallbackMember` (no fix; was `manualMember`): "This effect member has no automatic rewrite. Fix: see the replacement in the guide." Data `{ api, anchor }`, link `#<anchor>`.
- `fallbackModule` (no fix; was `manualModule`): "This effect module has no automatic path. Fix: see the module's fate in the guide." Data `{ module, fate }`, link `#not-yet-covered`.
- `fallbackImportShape` (no fix; was `manualImportShape`): "A default import of effect cannot be rewritten. Fix: use named imports." Link `#imports`.
- `fallbackReExport` (no fix; was `manualReExport`): "A re-export from effect cannot be rewritten. Fix: re-export from the better-effect package." Link `#imports`.
- `retiredName` (no fix): "This name is retired and has no better-effect import. Fix: see its replacement in the guide (`run`, inline `airlock`, `wire`)." Data `{ name }`, link `#imports`.

Placement of added imports (decided here, see Findings): in place of the first removed `effect` declaration when there is one; otherwise after the last existing import declaration; with no imports at all, before the first statement but after a shebang line and after a file-header comment that is separated from the statement by a blank line. Added declarations come in this order: package declarations (core, schedule, cache, wire, test), then generated-module declarations by specifier (ASCII). Inside each module, `import type` declaration first, then value declaration; specifiers sorted alphabetically (case-sensitive, ASCII).

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-imports` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint (syntax-only, no type information is used)
  And "better-effect packages" means `@better-effect/core`, `@better-effect/schedule`, `@better-effect/cache`, `@better-effect/wire`, `@better-effect/test`
  And the option `importStyle` is `packages` unless a scenario says otherwise
```

## Auto: adding imports

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06 @pr55:src/handler.ts:14
Scenario: a core name introduced by another fixer is imported and the dead effect declaration is dropped
  Given the source below, where `op` was already written by an earlier rule and `Effect` has no references
  When the rule runs with --fix
  Then it reports `autoAddImport` at 2:20 with data name `op` and source `@better-effect/core`
  And it reports `autoRemoveSpecifier` at 1:10 with data name `Effect`
  And the output is the second block
  And comments and spacing outside the replaced declaration are unchanged
```
```ts
import { Effect } from 'effect';
export const one = op()(async () => 1);
```
```ts
import { op } from '@better-effect/core';
export const one = op()(async () => 1);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: the name is merged into an existing better-effect import with sorted specifiers
  Given the source below
  When the rule runs with --fix
  Then it reports `autoAddImport` for `op`
  And the output merges `op` into the existing declaration, alphabetically
  And no second declaration from the same package and kind is created
```
```ts
import { run } from '@better-effect/core';
const x = op()(async () => 1);
export const y = run(x);
```
```ts
import { op, run } from '@better-effect/core';
const x = op()(async () => 1);
export const y = run(x);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: type-only names go to a separate top-level import type
  Given the source below where `Op` is used only in a type position and `op` in a value position
  When the rule runs with --fix
  Then the output has one `import type { Op }` declaration followed by one `import { op }` declaration, both from the core package
  And no inline `type` modifier is used inside braces
```
```ts
const f = (): Op<number> => op()(async () => 1);
```
```ts
import type { Op } from '@better-effect/core';
import { op } from '@better-effect/core';
const f = (): Op<number> => op()(async () => 1);
```

```gherkin
@rule:migrate-imports @fix:auto @phase3 @map:effect @D-YE-06
Scenario: names are routed to their package by KNOWN_NAMES
  Given the source below uses `retry`, `exponential`, `memo`, `wire`, `fakeClock`, `expectOk`, `airlock`, `any` and `run` with no bindings
  When the rule runs with --fix
  Then one declaration is added per package, in the package order core, schedule, cache, wire, test
  And specifiers inside a declaration are sorted
  And there is no `lazy` import: the wire wrapper is gone
```
```ts
export const a = retry(job, { times: 2, policy: exponential({ base: 100, factor: 2 }) });
export const b = memo(load, { key: (id: string) => id });
export const c = wire(factories);
export const d = fakeClock();
export const e = expectOk(await run(job, {}));
export const f = airlock({ classify })((signal) => call(signal));
export const g = any([a1, a2]);
```
```ts
import { airlock, any, run } from '@better-effect/core';
import { exponential, retry } from '@better-effect/schedule';
import { memo } from '@better-effect/cache';
import { wire } from '@better-effect/wire';
import { expectOk, fakeClock } from '@better-effect/test';
export const a = retry(job, { times: 2, policy: exponential({ base: 100, factor: 2 }) });
export const b = memo(load, { key: (id: string) => id });
export const c = wire(factories);
export const d = fakeClock();
export const e = expectOk(await run(job, {}));
export const f = airlock({ classify })((signal) => call(signal));
export const g = any([a1, a2]);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect/Effect @D-YE-06
Scenario: a namespace import of a subpath module is removed once it is unused
  Given the source below, in which the only former use of the `Effect` namespace has been rewritten to `op`
  When the rule runs with --fix
  Then it reports `autoRemoveSpecifier` for the namespace binding `Effect`
  And the whole declaration is replaced by the `op` import
```
```ts
import * as Effect from 'effect/Effect';
export const z = op()(async () => 0);
```
```ts
import { op } from '@better-effect/core';
export const z = op()(async () => 0);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: only the dead specifiers are removed from a mixed effect import
  Given `Effect` still has a reference (reported separately) and `Duration` has none
  When the rule runs with --fix
  Then `Duration` is dropped from the braces and `Effect` stays
  And the quote style and the trailing semicolon of the declaration are kept
```
```ts
import { Duration, Effect } from 'effect';
export const t = Effect.timeout(job, 1000);
```
```ts
import { Effect } from 'effect';
export const t = Effect.timeout(job, 1000);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: an aliased effect import is tracked by its local name
  Given `Effect` is imported as `E` and has no references
  When the rule runs with --fix
  Then the whole declaration is removed and the added `op` import takes its place
  And a different local name `Effect` declared elsewhere is not confused with the alias
```
```ts
import { Effect as E } from 'effect';
export const q = op()(async () => 2);
```
```ts
import { op } from '@better-effect/core';
export const q = op()(async () => 2);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: both effect and effect/Effect are imported and both die
  Given two effect declarations whose bindings are all unused
  When the rule runs with --fix
  Then both declarations are removed in one pass
  And the new import takes the place of the first removed declaration
```
```ts
import { Duration } from 'effect';
import { Effect } from 'effect/Effect';
export const r = op()(async () => 3);
```
```ts
import { op } from '@better-effect/core';
export const r = op()(async () => 3);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: a type-only effect import is removed when its type references are gone
  Given `import type { Effect } from 'effect'` and the only type reference was already rewritten to `Op`
  When the rule runs with --fix
  Then the declaration is removed and an `import type { Op }` declaration is added
```
```ts
import type { Effect } from 'effect';
export type Job = Op<number>;
```
```ts
import type { Op } from '@better-effect/core';
export type Job = Op<number>;
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: a shebang line and a file-header comment stay first when no import exists
  Given a file with a shebang, a header comment, a blank line and no import declarations
  When the rule runs with --fix
  Then the new import is inserted after the header comment block and before the first statement
  And the shebang stays on line 1
```
```ts
#!/usr/bin/env node
// Operator tool, runs by hand.

export const main = op()(async () => 4);
```
```ts
#!/usr/bin/env node
// Operator tool, runs by hand.

import { op } from '@better-effect/core';
export const main = op()(async () => 4);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: CRLF line endings are preserved in added and removed text
  Given a source whose lines end in CRLF
  When the rule runs with --fix
  Then every inserted line ends in CRLF as well and no LF-only line appears in the output
```
```ts
import { Effect } from 'effect';\r\nexport const c = op()(async () => 5);\r\n
```
```ts
import { op } from '@better-effect/core';\r\nexport const c = op()(async () => 5);\r\n
```

## Auto: every name the migration rules emit (phase 3)

```gherkin
@rule:migrate-imports @fix:auto @phase3 @D-YE-06 @MG-01
Scenario Outline: a core function name with no binding is imported from the core package
  Given the source `export const x = <name>(input);` with no binding for `<name>`
  When the rule runs with --fix
  Then it reports `autoAddImport` with data name `<name>` and source `@better-effect/core`
  And the output has `import { <name> } from '@better-effect/core';` before the statement
  Examples:
    | name        |
    | op          |
    | run         |
    | airlock     |
    | map         |
    | mapError    |
    | tap         |
    | orElse      |
    | recover     |
    | provide     |
    | settle      |
    | asResult    |
    | shield      |
    | scope       |
    | all         |
    | allSettled  |
    | race        |
    | any         |
    | timeout     |
    | idempotent  |
    | resource    |
    | ok          |
    | err         |
```

```gherkin
@rule:migrate-imports @fix:auto @phase3 @D-YE-06
Scenario Outline: a function name of another package is imported from that package
  Given the source `export const x = <name>(input);` with no binding for `<name>`
  When the rule runs with --fix
  Then the output has `import { <name> } from '<package>';` before the statement
  Examples:
    | name          | package                  |
    | retry         | @better-effect/schedule  |
    | repeat        | @better-effect/schedule  |
    | exponential   | @better-effect/schedule  |
    | memo          | @better-effect/cache     |
    | wire          | @better-effect/wire      |
    | fakeClock     | @better-effect/test      |
    | fakeDeps      | @better-effect/test      |
    | expectOk      | @better-effect/test      |
    | expectFailure | @better-effect/test      |
```

```gherkin
@rule:migrate-imports @fix:auto @phase3 @D-YE-06 @MG-01
Scenario Outline: a core type name is imported with a top-level import type
  Given the source `export type T = <name><X>;` with no binding for `<name>`
  When the rule runs with --fix
  Then the output has `import type { <name> } from '@better-effect/core';` before the statement and no inline `type` modifier
  Examples:
    | name       |
    | Op         |
    | AnyOp      |
    | ValueOf    |
    | ErrorOf    |
    | Deps       |
    | Result     |
    | RunContext |
    | Clock      |
```

```gherkin
@rule:migrate-imports @fix:auto @phase3 @MG-01 @D-YE-06
Scenario: NamedError, TimeoutLimitError and the release deadline constant are value imports from core
  Given a heritage `NamedError('X')`, an `instanceof TimeoutLimitError` test and the constant `DEFAULT_RELEASE_DEADLINE_MS`, none bound
  When the rule runs with --fix
  Then one core declaration with the three names, sorted, is added
```
```ts
export class X extends NamedError('X') {}
export const isLate = (e: unknown) => e instanceof TimeoutLimitError;
export const bound = DEFAULT_RELEASE_DEADLINE_MS;
```
```ts
import { DEFAULT_RELEASE_DEADLINE_MS, NamedError, TimeoutLimitError } from '@better-effect/core';
export class X extends NamedError('X') {}
export const isLate = (e: unknown) => e instanceof TimeoutLimitError;
export const bound = DEFAULT_RELEASE_DEADLINE_MS;
```

```gherkin
@rule:migrate-imports @fix:auto @phase3 @D-YE-06
Scenario: a typical migrated op file gets one core declaration with value and type names split
  Given a file that uses `op`, `use` and `fail` from the op context, `provide`, `timeout`, `scope`, `resource` and the type `Op`
  When the rule runs with --fix
  Then `use` and `fail` are not imported (they are destructured), the type goes to `import type` and the values to one declaration
```
```ts
export const job = op<{ errors: Gone }>()(async ({ use, fail }) => {
  await using r = await use(resource(open, close));
  const v = await use(timeout(provide(step, { r }), 1_000));
  return await use(scope(async (s) => v));
});
export const f = (): Op<number> => job;
```
```ts
import type { Op } from '@better-effect/core';
import { op, provide, resource, scope, timeout } from '@better-effect/core';
export const job = op<{ errors: Gone }>()(async ({ use, fail }) => {
  await using r = await use(resource(open, close));
  const v = await use(timeout(provide(step, { r }), 1_000));
  return await use(scope(async (s) => v));
});
export const f = (): Op<number> => job;
```

## Auto: generated modules (phase 3)

```gherkin
@rule:migrate-imports @fix:auto @phase3 @MG-01 @DV-12 @pr55:src/cli/aws-secrets.ts
Scenario: a generated name in src/sample.ts is imported by relative path with the .ts style
  Given the file `src/sample.ts` uses `flip(op)` with no binding and has no relative imports
  When the rule runs with --fix
  Then it reports `autoAddImport` with data name `flip` and source `./migrated/flip.ts`
  And the specifier is relative to the file and ends in `.ts` because the file gives no extension evidence
```
```ts
export const r = flip(write);
```
```ts
import { flip } from './migrated/flip.ts';
export const r = flip(write);
```

```gherkin
@rule:migrate-imports @fix:auto @phase3 @MG-01
Scenario: the extension follows the majority style of the file's relative imports
  Given three files, whose own relative imports are `.js`, `.ts` and extensionless
  When the rule runs with --fix in each
  Then the generated import ends in `.js`, `.ts` and nothing, respectively
```
```ts
import { a } from './a.js';
import { b } from './b.js';
export const r = flip(write);
```
```ts
import { a } from './a.js';
import { b } from './b.js';
import { flip } from './migrated/flip.js';
export const r = flip(write);
```
```ts
import { a } from './a.ts';
export const r = flip(write);
```
```ts
import { a } from './a.ts';
import { flip } from './migrated/flip.ts';
export const r = flip(write);
```
```ts
import { a } from './a';
import { b } from './b';
export const r = flip(write);
```
```ts
import { a } from './a';
import { b } from './b';
import { flip } from './migrated/flip';
export const r = flip(write);
```

```gherkin
@rule:migrate-imports @fix:auto @phase3 @MG-01
Scenario: the specifier is relative to the file's own directory
  Given `src/cli/endpoint.ts` and `test/endpoint.test.ts` both use `flip(op)` with no binding
  When the rule runs with --fix in each
  Then the specifiers are `../migrated/flip.ts` and `../src/migrated/flip.ts`
```
```ts
export const r = flip(write);
```
```ts
import { flip } from '../migrated/flip.ts';
export const r = flip(write);
```
```ts
export const r = flip(write);
```
```ts
import { flip } from '../src/migrated/flip.ts';
export const r = flip(write);
```

```gherkin
@rule:migrate-imports @fix:auto @phase3 @MG-01 @pr55:src/cli/ensure-endpoint.ts
Scenario: UnknownFailure comes from the generated airlock module at the project root
  Given `src/sample.ts` uses `new UnknownFailure({ cause })` with no binding
  When the rule runs with --fix
  Then it reports `autoAddImport` with data name `UnknownFailure` and source `../airlocks/unknown.ts`
```
```ts
export const classify = (cause: unknown) => new UnknownFailure({ cause });
```
```ts
import { UnknownFailure } from '../airlocks/unknown.ts';
export const classify = (cause: unknown) => new UnknownFailure({ cause });
```

```gherkin
@rule:migrate-imports @fix:auto @phase3 @MG-01 @DV-24
Scenario: the logger helper and its type share one module and come after the package imports
  Given the file uses `consoleLogger()`, the type `MigratedLogger`, `parseDurationMs(x)` and `op`, none bound
  When the rule runs with --fix
  Then the core import comes first, then the generated declarations sorted by specifier: `./migrated/duration.ts`, then `./migrated/log.ts` with `import type` before the value declaration
```
```ts
export const log = consoleLogger();
export const make = op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => { deps.log.info('x'); });
export const wait = parseDurationMs('1 minute 30 seconds');
```
```ts
import { op } from '@better-effect/core';
import { parseDurationMs } from './migrated/duration.ts';
import type { MigratedLogger } from './migrated/log.ts';
import { consoleLogger } from './migrated/log.ts';
export const log = consoleLogger();
export const make = op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => { deps.log.info('x'); });
export const wait = parseDurationMs('1 minute 30 seconds');
```

```gherkin
@rule:migrate-imports @fix:none @phase3 @MG-01
Scenario: a generated import already written by the emitting rule is not added again
  Given `flip` and `UnknownFailure` are already imported (migrate-combinators and migrate-promise-interop write their own helper imports)
  When the rule runs
  Then there is no report and the text does not change
```
```ts
import { flip } from './migrated/flip.ts';
import { UnknownFailure } from '../airlocks/unknown.ts';
export const r = flip(write);
export const c = (cause: unknown) => new UnknownFailure({ cause });
```

```gherkin
@rule:migrate-imports @fix:none @phase3 @MG-01 @D-YE-06
Scenario: a locally declared generated name is never imported
  Given the file declares its own `flip` function
  When the rule runs
  Then there is no report
```
```ts
const flip = (x: number) => -x;
flip(1);
```

## Auto: import style kit (open question)

```gherkin
@rule:migrate-imports @fix:auto @phase3 @⚑ @PT-19 @DV-31 @DL-30 @map:effect
Scenario: the kit style imports every package from the umbrella package subpaths
  Given the option `importStyle` is `kit` and the source below uses names of all five packages with no bindings
  When the rule runs with --fix
  Then core names come from `@better-effect/kit` and the others from `@better-effect/kit/<subpath>`, in the package order core, schedule, cache, wire, test
```
```ts
export const a = retry(op1, { times: 2 });
export const b = memo(load, { key: (id: string) => id });
export const c = wire(factories);
export const d = fakeClock();
export const e = run(op1, {});
```
```ts
import { run } from '@better-effect/kit';
import { retry } from '@better-effect/kit/schedule';
import { memo } from '@better-effect/kit/cache';
import { wire } from '@better-effect/kit/wire';
import { fakeClock } from '@better-effect/kit/test';
export const a = retry(op1, { times: 2 });
export const b = memo(load, { key: (id: string) => id });
export const c = wire(factories);
export const d = fakeClock();
export const e = run(op1, {});
```

```gherkin
@rule:migrate-imports @fix:auto @phase3 @⚑ @PT-19 @DV-31
Scenario: the default style keeps separate packages
  Given no option is set (default `packages`) and the same source as the kit scenario for `retry`
  When the rule runs with --fix
  Then the import comes from `@better-effect/schedule`
```
```ts
export const a = retry(op1, { times: 2 });
```
```ts
import { retry } from '@better-effect/schedule';
export const a = retry(op1, { times: 2 });
```

```gherkin
@rule:migrate-imports @fix:auto @phase3 @⚑ @PT-19 @DV-31
Scenario: a file never mixes styles: an existing declaration in either spelling takes the name
  Given the option is `kit` and the file already imports `op` from `@better-effect/core`
  When the rule runs with --fix
  Then `run` is merged into the existing `@better-effect/core` declaration, no second declaration is created
```
```ts
import { op } from '@better-effect/core';
export const a = op()(async () => 1);
export const b = run(a, {});
```
```ts
import { op, run } from '@better-effect/core';
export const a = op()(async () => 1);
export const b = run(a, {});
```

```gherkin
@rule:migrate-imports @fix:auto @phase3 @⚑ @PT-19 @DV-31 @MG-01
Scenario: generated-module imports do not depend on the import style
  Given the option is `kit` and the file uses `flip(op)` with no binding
  When the rule runs with --fix
  Then the import is the relative generated one
```
```ts
export const r = flip(write);
```
```ts
import { flip } from './migrated/flip.ts';
export const r = flip(write);
```

## Retired names (report, no fix)

```gherkin
@rule:migrate-imports @fix:none @phase3 @DV-01 @C-WIRE
Scenario Outline: an unbound retired name is reported and never imported
  Given the source `export const x = <name>(input);` with no binding for `<name>`
  When the rule runs with --fix
  Then it reports `retiredName` at 1:18 with data name `<name>` and link `#imports`
  And no import is added and the text does not change
  Examples:
    | name        |
    | runOrThrow  |
    | fromPromise |
    | lazy        |
    | OpFailure   |
    | Outcome     |
```

## Valid

```gherkin
@rule:migrate-imports @fix:none @map:effect @D-YE-06
Scenario: an effect specifier that still has references is kept
  Given the source below
  When the rule runs with --fix
  Then no import fix is produced and `Effect` stays imported
  And the member call is reported by the rule that owns it (here migrate-run, `fallbackRunFork`), which is not an import fix
```
```ts
import { Effect } from 'effect';
Effect.runFork(x);
```

```gherkin
@rule:migrate-imports @fix:none @D-YE-06
Scenario: a locally declared name is never imported (collision guard)
  Given a file that declares its own `recover` function and calls it
  When the rule runs
  Then there is no report and no import is added, because the name already has a binding
```
```ts
const recover = () => 0;
recover();
```

```gherkin
@rule:migrate-imports @fix:none @D-YE-06
Scenario: a name that is shadowed in an inner scope does not count as unbound
  Given a function parameter called `op` and a call to it
  When the rule runs
  Then there is no report, since `op` resolves to the parameter
```
```ts
export function apply(op: (n: number) => number) {
  return op(1);
}
```

```gherkin
@rule:migrate-imports @fix:none @D-YE-06
Scenario: type-only import of a better-effect name that is already present
  Given `Op` is imported as a type and used as a type
  When the rule runs
  Then there is no report
```
```ts
import type { Op } from '@better-effect/core';
export const f = (): Op<number> => g;
```

```gherkin
@rule:migrate-imports @fix:none @phase3 @D-YE-06
Scenario: context members of an op body are bindings, not unbound names
  Given an op body that destructures `use` and `fail` and calls them
  When the rule runs
  Then there is no report and no import is added
```
```ts
import { op } from '@better-effect/core';
export const a = op<{ errors: Gone }>()(async ({ use, fail }) => {
  const v = await use(load);
  return v ? v : fail(new Gone());
});
```

## Namespace use of a name that is also an effect module (T-1320)

`Clock` is both a better-effect type name and an effect module. An unbound `Clock` that is the object of a member access (`Clock.currentTimeMillis`) is the effect module used as a namespace, so it is never imported as the type; the owning rule (`migrate-time`) rewrites the member, and a later pass adds `Clock` only if a type use of it is left.

```gherkin
@rule:migrate-imports @fix:none @T-1320
Scenario: an unbound effect module used as a namespace is not imported as a type
  Given the source below, where `Clock` has no binding and its member is read
  When the rule runs with --fix
  Then there is no report and no import is added (no `import type { Clock }`)
```
```ts
export const read = Clock.currentTimeMillis;
```

```gherkin
@rule:migrate-imports @fix:auto @T-1320
Scenario: an unbound Clock used as a type is still imported
  Given the source below, where `Clock` is only a type annotation
  When the rule runs with --fix
  Then it reports `autoAddImport` at 1:19 with data name `Clock` and source `@better-effect/core`
  And the output is the second block
```
```ts
export type Reader = Clock;
```
```ts
import type { Clock } from '@better-effect/core';
export type Reader = Clock;
```

```gherkin
@rule:migrate-imports @fix:auto @T-1320
Scenario: a namespace read next to a type use of the same unbound name imports the type once (exceptional)
  Given the source below uses `Clock` as a type and `Clock.currentTimeMillis` as a namespace
  When the rule runs with --fix
  Then the type import is added once and the namespace use does not add a second name
```
```ts
export type Reader = Clock;
export const read = Clock.currentTimeMillis;
```
```ts
import type { Clock } from '@better-effect/core';
export type Reader = Clock;
export const read = Clock.currentTimeMillis;
```

## Reports without a fix (fallback; code stays valid)

```gherkin
@rule:migrate-imports @fix:none @phase3 @map:Effect.partition @D-YE-06
Scenario: an effect member that no rule maps is reported with its fate and guide link
  Given a member of the generic C08 rows that no migrate rule owns
  When the rule runs
  Then it reports `fallbackMember` at 1:1 with data api `Effect.partition` and the anchor from its mapping entry
  And no fix and no suggestion are offered
```
```ts
Effect.partition(xs, f);
```

```gherkin
@rule:migrate-imports @fix:none @phase3 @map:effect @D-YE-06
Scenario: an import of a module without any automatic path is reported
  Given `Stream` is imported from effect
  When the rule runs
  Then it reports `fallbackModule` at 1:10 with the fate text taken from `MODULE_FATES['Stream']` and link `#not-yet-covered`
  And the import declaration is left in place
```
```ts
import { Stream } from 'effect';
```

```gherkin
@rule:migrate-imports @fix:none @phase3 @map:effect @D-YE-06
Scenario: a default import of effect is reported and never fixed
  Given `import effect from 'effect'`
  When the rule runs with --fix
  Then it reports `fallbackImportShape` at 1:8
  And the output equals the input
```
```ts
import effect from 'effect';
```

```gherkin
@rule:migrate-imports @fix:none @phase3 @map:effect @D-YE-06
Scenario: a re-export from effect is reported without a fix
  Given `export { Effect } from 'effect'`
  When the rule runs with --fix
  Then it reports `fallbackReExport` at 1:1 and the output equals the input
```
```ts
export { Effect } from 'effect';
```

```gherkin
@rule:migrate-imports @fix:none @phase3 @map:effect/Layer @D-YE-06
Scenario: a subpath module without a rule is reported by module name
  Given `import { Layer } from 'effect/Layer'` whose uses are not migrated yet
  When the rule runs
  Then no import fix is produced while `Layer` has references
  And the unmigrated members are reported through `fallbackMember` with their anchors
```
```ts
import { Layer } from 'effect/Layer';
export const l = Layer.scoped(Svc, build);
```

## Exceptional, idempotency and host parity

```gherkin
@rule:migrate-imports @fix:auto @D-YE-06
Scenario: a leading comment attached to the removed import is kept
  Given a comment line directly above the dead effect import
  When the rule runs with --fix
  Then the comment stays above the replacement import
```
```ts
// load helpers
import { Effect } from 'effect';
export const k = op()(async () => 6);
```
```ts
// load helpers
import { op } from '@better-effect/core';
export const k = op()(async () => 6);
```

```gherkin
@rule:migrate-imports @fix:none @D-YE-05 @D-YE-06
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-imports @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source of the scenario "a core name introduced by another fixer ..."
  When the rule runs with --fix in <host>
  Then the output is byte-identical to the expected output block of that scenario
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-imports] a generated import already written by the emitting rule is not added again',
    code: lines(
      "import { flip } from './migrated/flip.ts';",
      "import { UnknownFailure } from '../airlocks/unknown.ts';",
      'export const r = flip(write);',
      'export const c = (cause: unknown) => new UnknownFailure({ cause });',
    ),
  },
  {
    name: '[migrate-imports] a locally declared generated name is never imported',
    code: lines('const flip = (x: number) => -x;', 'flip(1);'),
  },
  {
    name: '[migrate-imports] an effect specifier that still has references is kept',
    code: lines("import { Effect } from 'effect';", 'Effect.runFork(x);'),
  },
  {
    name: '[migrate-imports] a locally declared name is never imported (collision guard)',
    code: lines('const recover = () => 0;', 'recover();'),
  },
  {
    name: '[migrate-imports] a name that is shadowed in an inner scope does not count as unbound',
    code: lines('export function apply(op: (n: number) => number) {', '  return op(1);', '}'),
  },
  {
    name: '[migrate-imports] type-only import of a better-effect name that is already present',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      'export const f = (): Op<number> => g;',
    ),
  },
  {
    name: '[migrate-imports] context members of an op body are bindings, not unbound names',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const a = op<{ errors: Gone }>()(async ({ use, fail }) => {',
      '  const v = await use(load);',
      '  return v ? v : fail(new Gone());',
      '});',
    ),
  },
  {
    name: '[migrate-imports] an unbound effect module used as a namespace is not imported as a type',
    code: 'export const read = Clock.currentTimeMillis;',
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-imports] an unbound Clock used as a type is still imported',
    code: 'export type Reader = Clock;',
    errors: [report('autoAddImport', { name: 'Clock', source: '@better-effect/core' })],
    output: lines(
      "import type { Clock } from '@better-effect/core';",
      'export type Reader = Clock;',
    ),
  },
  {
    name: '[migrate-imports] a namespace read next to a type use of the same unbound name imports the type once (exceptional)',
    code: lines('export type Reader = Clock;', 'export const read = Clock.currentTimeMillis;'),
    errors: [report('autoAddImport', { name: 'Clock', source: '@better-effect/core' })],
    output: lines(
      "import type { Clock } from '@better-effect/core';",
      'export type Reader = Clock;',
      'export const read = Clock.currentTimeMillis;',
    ),
  },
  {
    name: '[migrate-imports] a core name introduced by another fixer is imported and the dead effect declaration is dropped',
    code: lines("import { Effect } from 'effect';", 'export const one = op()(async () => 1);'),
    errors: [
      reportAt('autoRemoveSpecifier', 1, 10, { name: 'Effect' }),
      reportAt('autoAddImport', 2, 20, {
        name: 'op',
        source: '@better-effect/core',
      }),
    ],
    output: lines(
      "import { op } from '@better-effect/core';",
      'export const one = op()(async () => 1);',
    ),
  },
  {
    name: '[migrate-imports] the name is merged into an existing better-effect import with sorted specifiers',
    code: lines(
      "import { run } from '@better-effect/core';",
      'const x = op()(async () => 1);',
      'export const y = run(x);',
    ),
    errors: [report('autoAddImport', { name: 'op', source: '@better-effect/core' })],
    output: lines(
      "import { op, run } from '@better-effect/core';",
      'const x = op()(async () => 1);',
      'export const y = run(x);',
    ),
  },
  {
    name: '[migrate-imports] type-only names go to a separate top-level import type',
    code: 'const f = (): Op<number> => op()(async () => 1);',
    errors: [
      report('autoAddImport', { name: 'Op', source: '@better-effect/core' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
    ],
    output: lines(
      "import type { Op } from '@better-effect/core';",
      "import { op } from '@better-effect/core';",
      'const f = (): Op<number> => op()(async () => 1);',
    ),
  },
  {
    name: '[migrate-imports] names are routed to their package by KNOWN_NAMES',
    code: lines(
      'export const a = retry(job, { times: 2, policy: exponential({ base: 100, factor: 2 }) });',
      'export const b = memo(load, { key: (id: string) => id });',
      'export const c = wire(factories);',
      'export const d = fakeClock();',
      'export const e = expectOk(await run(job, {}));',
      'export const f = airlock({ classify })((signal) => call(signal));',
      'export const g = any([a1, a2]);',
    ),
    errors: [
      report('autoAddImport', {
        name: 'retry',
        source: '@better-effect/schedule',
      }),
      report('autoAddImport', {
        name: 'exponential',
        source: '@better-effect/schedule',
      }),
      report('autoAddImport', { name: 'memo', source: '@better-effect/cache' }),
      report('autoAddImport', { name: 'wire', source: '@better-effect/wire' }),
      report('autoAddImport', {
        name: 'fakeClock',
        source: '@better-effect/test',
      }),
      report('autoAddImport', {
        name: 'expectOk',
        source: '@better-effect/test',
      }),
      report('autoAddImport', { name: 'run', source: '@better-effect/core' }),
      report('autoAddImport', {
        name: 'airlock',
        source: '@better-effect/core',
      }),
      report('autoAddImport', { name: 'any', source: '@better-effect/core' }),
    ],
    output: lines(
      "import { airlock, any, run } from '@better-effect/core';",
      "import { exponential, retry } from '@better-effect/schedule';",
      "import { memo } from '@better-effect/cache';",
      "import { wire } from '@better-effect/wire';",
      "import { expectOk, fakeClock } from '@better-effect/test';",
      'export const a = retry(job, { times: 2, policy: exponential({ base: 100, factor: 2 }) });',
      'export const b = memo(load, { key: (id: string) => id });',
      'export const c = wire(factories);',
      'export const d = fakeClock();',
      'export const e = expectOk(await run(job, {}));',
      'export const f = airlock({ classify })((signal) => call(signal));',
      'export const g = any([a1, a2]);',
    ),
  },
  {
    name: '[migrate-imports] a namespace import of a subpath module is removed once it is unused',
    code: lines(
      "import * as Effect from 'effect/Effect';",
      'export const z = op()(async () => 0);',
    ),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
    ],
    output: lines(
      "import { op } from '@better-effect/core';",
      'export const z = op()(async () => 0);',
    ),
  },
  {
    name: '[migrate-imports] only the dead specifiers are removed from a mixed effect import',
    code: lines(
      "import { Duration, Effect } from 'effect';",
      'export const t = Effect.timeout(job, 1000);',
    ),
    errors: [report('autoRemoveSpecifier', { name: 'Duration' })],
    output: lines(
      "import { Effect } from 'effect';",
      'export const t = Effect.timeout(job, 1000);',
    ),
  },
  {
    name: '[migrate-imports] an aliased effect import is tracked by its local name',
    code: lines("import { Effect as E } from 'effect';", 'export const q = op()(async () => 2);'),
    errors: [
      report('autoRemoveSpecifier', { name: 'E' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
    ],
    output: lines(
      "import { op } from '@better-effect/core';",
      'export const q = op()(async () => 2);',
    ),
  },
  {
    name: '[migrate-imports] both effect and effect/Effect are imported and both die',
    code: lines(
      "import { Duration } from 'effect';",
      "import { Effect } from 'effect/Effect';",
      'export const r = op()(async () => 3);',
    ),
    errors: [
      report('autoRemoveSpecifier', { name: 'Duration' }),
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
    ],
    output: lines(
      "import { op } from '@better-effect/core';",
      'export const r = op()(async () => 3);',
    ),
  },
  {
    name: '[migrate-imports] a type-only effect import is removed when its type references are gone',
    code: lines("import type { Effect } from 'effect';", 'export type Job = Op<number>;'),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'Op', source: '@better-effect/core' }),
    ],
    output: lines(
      "import type { Op } from '@better-effect/core';",
      'export type Job = Op<number>;',
    ),
  },
  {
    name: '[migrate-imports] a shebang line and a file-header comment stay first when no import exists',
    code: lines(
      '#!/usr/bin/env node',
      '// Operator tool, runs by hand.',
      '',
      'export const main = op()(async () => 4);',
    ),
    errors: [report('autoAddImport', { name: 'op', source: '@better-effect/core' })],
    output: lines(
      '#!/usr/bin/env node',
      '// Operator tool, runs by hand.',
      '',
      "import { op } from '@better-effect/core';",
      'export const main = op()(async () => 4);',
    ),
  },
  {
    name: '[migrate-imports] CRLF line endings are preserved in added and removed text',
    code: "import { Effect } from 'effect';\r\nexport const c = op()(async () => 5);\r\n",
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
    ],
    output:
      "import { op } from '@better-effect/core';\r\nexport const c = op()(async () => 5);\r\n",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (op)',
    code: 'export const x = op(input);',
    errors: [report('autoAddImport', { name: 'op', source: '@better-effect/core' })],
    output: "import { op } from '@better-effect/core';\nexport const x = op(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (run)',
    code: 'export const x = run(input);',
    errors: [report('autoAddImport', { name: 'run', source: '@better-effect/core' })],
    output: "import { run } from '@better-effect/core';\nexport const x = run(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (airlock)',
    code: 'export const x = airlock(input);',
    errors: [
      report('autoAddImport', {
        name: 'airlock',
        source: '@better-effect/core',
      }),
    ],
    output: "import { airlock } from '@better-effect/core';\nexport const x = airlock(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (map)',
    code: 'export const x = map(input);',
    errors: [report('autoAddImport', { name: 'map', source: '@better-effect/core' })],
    output: "import { map } from '@better-effect/core';\nexport const x = map(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (mapError)',
    code: 'export const x = mapError(input);',
    errors: [
      report('autoAddImport', {
        name: 'mapError',
        source: '@better-effect/core',
      }),
    ],
    output: "import { mapError } from '@better-effect/core';\nexport const x = mapError(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (tap)',
    code: 'export const x = tap(input);',
    errors: [report('autoAddImport', { name: 'tap', source: '@better-effect/core' })],
    output: "import { tap } from '@better-effect/core';\nexport const x = tap(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (orElse)',
    code: 'export const x = orElse(input);',
    errors: [
      report('autoAddImport', {
        name: 'orElse',
        source: '@better-effect/core',
      }),
    ],
    output: "import { orElse } from '@better-effect/core';\nexport const x = orElse(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (recover)',
    code: 'export const x = recover(input);',
    errors: [
      report('autoAddImport', {
        name: 'recover',
        source: '@better-effect/core',
      }),
    ],
    output: "import { recover } from '@better-effect/core';\nexport const x = recover(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (provide)',
    code: 'export const x = provide(input);',
    errors: [
      report('autoAddImport', {
        name: 'provide',
        source: '@better-effect/core',
      }),
    ],
    output: "import { provide } from '@better-effect/core';\nexport const x = provide(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (settle)',
    code: 'export const x = settle(input);',
    errors: [
      report('autoAddImport', {
        name: 'settle',
        source: '@better-effect/core',
      }),
    ],
    output: "import { settle } from '@better-effect/core';\nexport const x = settle(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (idempotent)',
    code: 'export const x = idempotent(input);',
    errors: [
      report('autoAddImport', {
        name: 'idempotent',
        source: '@better-effect/core',
      }),
    ],
    output:
      "import { idempotent } from '@better-effect/core';\nexport const x = idempotent(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (asResult)',
    code: 'export const x = asResult(input);',
    errors: [
      report('autoAddImport', {
        name: 'asResult',
        source: '@better-effect/core',
      }),
    ],
    output: "import { asResult } from '@better-effect/core';\nexport const x = asResult(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (shield)',
    code: 'export const x = shield(input);',
    errors: [
      report('autoAddImport', {
        name: 'shield',
        source: '@better-effect/core',
      }),
    ],
    output: "import { shield } from '@better-effect/core';\nexport const x = shield(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (scope)',
    code: 'export const x = scope(input);',
    errors: [report('autoAddImport', { name: 'scope', source: '@better-effect/core' })],
    output: "import { scope } from '@better-effect/core';\nexport const x = scope(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (all)',
    code: 'export const x = all(input);',
    errors: [report('autoAddImport', { name: 'all', source: '@better-effect/core' })],
    output: "import { all } from '@better-effect/core';\nexport const x = all(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (allSettled)',
    code: 'export const x = allSettled(input);',
    errors: [
      report('autoAddImport', {
        name: 'allSettled',
        source: '@better-effect/core',
      }),
    ],
    output:
      "import { allSettled } from '@better-effect/core';\nexport const x = allSettled(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (race)',
    code: 'export const x = race(input);',
    errors: [report('autoAddImport', { name: 'race', source: '@better-effect/core' })],
    output: "import { race } from '@better-effect/core';\nexport const x = race(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (any)',
    code: 'export const x = any(input);',
    errors: [report('autoAddImport', { name: 'any', source: '@better-effect/core' })],
    output: "import { any } from '@better-effect/core';\nexport const x = any(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (timeout)',
    code: 'export const x = timeout(input);',
    errors: [
      report('autoAddImport', {
        name: 'timeout',
        source: '@better-effect/core',
      }),
    ],
    output: "import { timeout } from '@better-effect/core';\nexport const x = timeout(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (resource)',
    code: 'export const x = resource(input);',
    errors: [
      report('autoAddImport', {
        name: 'resource',
        source: '@better-effect/core',
      }),
    ],
    output: "import { resource } from '@better-effect/core';\nexport const x = resource(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (ok)',
    code: 'export const x = ok(input);',
    errors: [report('autoAddImport', { name: 'ok', source: '@better-effect/core' })],
    output: "import { ok } from '@better-effect/core';\nexport const x = ok(input);",
  },
  {
    name: '[migrate-imports] a core function name with no binding is imported from the core package (err)',
    code: 'export const x = err(input);',
    errors: [report('autoAddImport', { name: 'err', source: '@better-effect/core' })],
    output: "import { err } from '@better-effect/core';\nexport const x = err(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (retry)',
    code: 'export const x = retry(input);',
    errors: [
      report('autoAddImport', {
        name: 'retry',
        source: '@better-effect/schedule',
      }),
    ],
    output: "import { retry } from '@better-effect/schedule';\nexport const x = retry(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (repeat)',
    code: 'export const x = repeat(input);',
    errors: [
      report('autoAddImport', {
        name: 'repeat',
        source: '@better-effect/schedule',
      }),
    ],
    output: "import { repeat } from '@better-effect/schedule';\nexport const x = repeat(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (exponential)',
    code: 'export const x = exponential(input);',
    errors: [
      report('autoAddImport', {
        name: 'exponential',
        source: '@better-effect/schedule',
      }),
    ],
    output:
      "import { exponential } from '@better-effect/schedule';\nexport const x = exponential(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (memo)',
    code: 'export const x = memo(input);',
    errors: [report('autoAddImport', { name: 'memo', source: '@better-effect/cache' })],
    output: "import { memo } from '@better-effect/cache';\nexport const x = memo(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (wire)',
    code: 'export const x = wire(input);',
    errors: [report('autoAddImport', { name: 'wire', source: '@better-effect/wire' })],
    output: "import { wire } from '@better-effect/wire';\nexport const x = wire(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (fakeClock)',
    code: 'export const x = fakeClock(input);',
    errors: [
      report('autoAddImport', {
        name: 'fakeClock',
        source: '@better-effect/test',
      }),
    ],
    output: "import { fakeClock } from '@better-effect/test';\nexport const x = fakeClock(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (fakeDeps)',
    code: 'export const x = fakeDeps(input);',
    errors: [
      report('autoAddImport', {
        name: 'fakeDeps',
        source: '@better-effect/test',
      }),
    ],
    output: "import { fakeDeps } from '@better-effect/test';\nexport const x = fakeDeps(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (expectOk)',
    code: 'export const x = expectOk(input);',
    errors: [
      report('autoAddImport', {
        name: 'expectOk',
        source: '@better-effect/test',
      }),
    ],
    output: "import { expectOk } from '@better-effect/test';\nexport const x = expectOk(input);",
  },
  {
    name: '[migrate-imports] a function name of another package is imported from that package (expectFailure)',
    code: 'export const x = expectFailure(input);',
    errors: [
      report('autoAddImport', {
        name: 'expectFailure',
        source: '@better-effect/test',
      }),
    ],
    output:
      "import { expectFailure } from '@better-effect/test';\nexport const x = expectFailure(input);",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (Op)',
    code: 'export type T = Op<X>;',
    errors: [report('autoAddImport', { name: 'Op', source: '@better-effect/core' })],
    output: "import type { Op } from '@better-effect/core';\nexport type T = Op<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (AnyOp)',
    code: 'export type T = AnyOp<X>;',
    errors: [report('autoAddImport', { name: 'AnyOp', source: '@better-effect/core' })],
    output: "import type { AnyOp } from '@better-effect/core';\nexport type T = AnyOp<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (ValueOf)',
    code: 'export type T = ValueOf<X>;',
    errors: [
      report('autoAddImport', {
        name: 'ValueOf',
        source: '@better-effect/core',
      }),
    ],
    output: "import type { ValueOf } from '@better-effect/core';\nexport type T = ValueOf<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (ErrorOf)',
    code: 'export type T = ErrorOf<X>;',
    errors: [
      report('autoAddImport', {
        name: 'ErrorOf',
        source: '@better-effect/core',
      }),
    ],
    output: "import type { ErrorOf } from '@better-effect/core';\nexport type T = ErrorOf<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (Deps)',
    code: 'export type T = Deps<X>;',
    errors: [report('autoAddImport', { name: 'Deps', source: '@better-effect/core' })],
    output: "import type { Deps } from '@better-effect/core';\nexport type T = Deps<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (Result)',
    code: 'export type T = Result<X>;',
    errors: [
      report('autoAddImport', {
        name: 'Result',
        source: '@better-effect/core',
      }),
    ],
    output: "import type { Result } from '@better-effect/core';\nexport type T = Result<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (RunContext)',
    code: 'export type T = RunContext<X>;',
    errors: [
      report('autoAddImport', {
        name: 'RunContext',
        source: '@better-effect/core',
      }),
    ],
    output:
      "import type { RunContext } from '@better-effect/core';\nexport type T = RunContext<X>;",
  },
  {
    name: '[migrate-imports] a core type name is imported with a top-level import type (Clock)',
    code: 'export type T = Clock<X>;',
    errors: [report('autoAddImport', { name: 'Clock', source: '@better-effect/core' })],
    output: "import type { Clock } from '@better-effect/core';\nexport type T = Clock<X>;",
  },
  {
    name: '[migrate-imports] NamedError, TimeoutLimitError and the release deadline constant are value imports from core',
    code: lines(
      "export class X extends NamedError('X') {}",
      'export const isLate = (e: unknown) => e instanceof TimeoutLimitError;',
      'export const bound = DEFAULT_RELEASE_DEADLINE_MS;',
    ),
    errors: [
      report('autoAddImport', {
        name: 'NamedError',
        source: '@better-effect/core',
      }),
      report('autoAddImport', {
        name: 'TimeoutLimitError',
        source: '@better-effect/core',
      }),
      report('autoAddImport', {
        name: 'DEFAULT_RELEASE_DEADLINE_MS',
        source: '@better-effect/core',
      }),
    ],
    output: lines(
      "import { DEFAULT_RELEASE_DEADLINE_MS, NamedError, TimeoutLimitError } from '@better-effect/core';",
      "export class X extends NamedError('X') {}",
      'export const isLate = (e: unknown) => e instanceof TimeoutLimitError;',
      'export const bound = DEFAULT_RELEASE_DEADLINE_MS;',
    ),
  },
  {
    name: '[migrate-imports] a typical migrated op file gets one core declaration with value and type names split',
    code: lines(
      'export const job = op<{ errors: Gone }>()(async ({ use, fail }) => {',
      '  await using r = await use(resource(open, close));',
      '  const v = await use(timeout(provide(step, { r }), 1_000));',
      '  return await use(scope(async (s) => v));',
      '});',
      'export const f = (): Op<number> => job;',
    ),
    errors: [
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
      report('autoAddImport', {
        name: 'resource',
        source: '@better-effect/core',
      }),
      report('autoAddImport', {
        name: 'timeout',
        source: '@better-effect/core',
      }),
      report('autoAddImport', {
        name: 'provide',
        source: '@better-effect/core',
      }),
      report('autoAddImport', { name: 'scope', source: '@better-effect/core' }),
      report('autoAddImport', { name: 'Op', source: '@better-effect/core' }),
    ],
    output: lines(
      "import type { Op } from '@better-effect/core';",
      "import { op, provide, resource, scope, timeout } from '@better-effect/core';",
      'export const job = op<{ errors: Gone }>()(async ({ use, fail }) => {',
      '  await using r = await use(resource(open, close));',
      '  const v = await use(timeout(provide(step, { r }), 1_000));',
      '  return await use(scope(async (s) => v));',
      '});',
      'export const f = (): Op<number> => job;',
    ),
  },
  {
    name: '[migrate-imports] a generated name in src/sample.ts is imported by relative path with the .ts style',
    code: 'export const r = flip(write);',
    errors: [report('autoAddImport', { name: 'flip', source: './migrated/flip.ts' })],
    output: lines("import { flip } from './migrated/flip.ts';", 'export const r = flip(write);'),
  },
  {
    name: "[migrate-imports] the extension follows the majority style of the file's relative imports (.js)",
    code: lines(
      "import { a } from './a.js';",
      "import { b } from './b.js';",
      'export const r = flip(write);',
    ),
    errors: [report('autoAddImport', { name: 'flip', source: './migrated/flip.js' })],
    output: lines(
      "import { a } from './a.js';",
      "import { b } from './b.js';",
      "import { flip } from './migrated/flip.js';",
      'export const r = flip(write);',
    ),
  },
  {
    name: "[migrate-imports] the extension follows the majority style of the file's relative imports (.ts)",
    code: lines("import { a } from './a.ts';", 'export const r = flip(write);'),
    errors: [report('autoAddImport', { name: 'flip', source: './migrated/flip.ts' })],
    output: lines(
      "import { a } from './a.ts';",
      "import { flip } from './migrated/flip.ts';",
      'export const r = flip(write);',
    ),
  },
  {
    name: "[migrate-imports] the extension follows the majority style of the file's relative imports (extensionless)",
    code: lines(
      "import { a } from './a';",
      "import { b } from './b';",
      'export const r = flip(write);',
    ),
    errors: [report('autoAddImport', { name: 'flip', source: './migrated/flip' })],
    output: lines(
      "import { a } from './a';",
      "import { b } from './b';",
      "import { flip } from './migrated/flip';",
      'export const r = flip(write);',
    ),
  },
  {
    name: "[migrate-imports] the specifier is relative to the file's own directory (src/cli)",
    code: 'export const r = flip(write);',
    filename: 'src/cli/endpoint.ts',
    errors: [report('autoAddImport', { name: 'flip', source: '../migrated/flip.ts' })],
    output: lines("import { flip } from '../migrated/flip.ts';", 'export const r = flip(write);'),
  },
  {
    name: "[migrate-imports] the specifier is relative to the file's own directory (test)",
    code: 'export const r = flip(write);',
    filename: 'test/endpoint.test.ts',
    errors: [
      report('autoAddImport', {
        name: 'flip',
        source: '../src/migrated/flip.ts',
      }),
    ],
    output: lines(
      "import { flip } from '../src/migrated/flip.ts';",
      'export const r = flip(write);',
    ),
  },
  {
    name: '[migrate-imports] UnknownFailure comes from the generated airlock module at the project root',
    code: 'export const classify = (cause: unknown) => new UnknownFailure({ cause });',
    errors: [
      report('autoAddImport', {
        name: 'UnknownFailure',
        source: '../airlocks/unknown.ts',
      }),
    ],
    output: lines(
      "import { UnknownFailure } from '../airlocks/unknown.ts';",
      'export const classify = (cause: unknown) => new UnknownFailure({ cause });',
    ),
  },
  {
    name: '[migrate-imports] the logger helper and its type share one module and come after the package imports',
    code: lines(
      'export const log = consoleLogger();',
      "export const make = op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => { deps.log.info('x'); });",
      "export const wait = parseDurationMs('1 minute 30 seconds');",
    ),
    errors: [
      report('autoAddImport', {
        name: 'consoleLogger',
        source: './migrated/log.ts',
      }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
      report('autoAddImport', {
        name: 'MigratedLogger',
        source: './migrated/log.ts',
      }),
      report('autoAddImport', {
        name: 'parseDurationMs',
        source: './migrated/duration.ts',
      }),
    ],
    output: lines(
      "import { op } from '@better-effect/core';",
      "import { parseDurationMs } from './migrated/duration.ts';",
      "import type { MigratedLogger } from './migrated/log.ts';",
      "import { consoleLogger } from './migrated/log.ts';",
      'export const log = consoleLogger();',
      "export const make = op<{ deps: { log: MigratedLogger } }>()(async ({ deps }) => { deps.log.info('x'); });",
      "export const wait = parseDurationMs('1 minute 30 seconds');",
    ),
  },
  {
    name: '[migrate-imports] the kit style imports every package from the umbrella package subpaths',
    code: lines(
      'export const a = retry(op1, { times: 2 });',
      'export const b = memo(load, { key: (id: string) => id });',
      'export const c = wire(factories);',
      'export const d = fakeClock();',
      'export const e = run(op1, {});',
    ),
    options: [{ importStyle: 'kit' }],
    errors: [
      report('autoAddImport', {
        name: 'retry',
        source: '@better-effect/kit/schedule',
      }),
      report('autoAddImport', {
        name: 'memo',
        source: '@better-effect/kit/cache',
      }),
      report('autoAddImport', {
        name: 'wire',
        source: '@better-effect/kit/wire',
      }),
      report('autoAddImport', {
        name: 'fakeClock',
        source: '@better-effect/kit/test',
      }),
      report('autoAddImport', { name: 'run', source: '@better-effect/kit' }),
    ],
    output: lines(
      "import { run } from '@better-effect/kit';",
      "import { retry } from '@better-effect/kit/schedule';",
      "import { memo } from '@better-effect/kit/cache';",
      "import { wire } from '@better-effect/kit/wire';",
      "import { fakeClock } from '@better-effect/kit/test';",
      'export const a = retry(op1, { times: 2 });',
      'export const b = memo(load, { key: (id: string) => id });',
      'export const c = wire(factories);',
      'export const d = fakeClock();',
      'export const e = run(op1, {});',
    ),
  },
  {
    name: '[migrate-imports] the default style keeps separate packages',
    code: 'export const a = retry(op1, { times: 2 });',
    errors: [
      report('autoAddImport', {
        name: 'retry',
        source: '@better-effect/schedule',
      }),
    ],
    output: lines(
      "import { retry } from '@better-effect/schedule';",
      'export const a = retry(op1, { times: 2 });',
    ),
  },
  {
    name: '[migrate-imports] a file never mixes styles: an existing declaration in either spelling takes the name',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const a = op()(async () => 1);',
      'export const b = run(a, {});',
    ),
    options: [{ importStyle: 'kit' }],
    errors: [report('autoAddImport', { name: 'run', source: '@better-effect/core' })],
    output: lines(
      "import { op, run } from '@better-effect/core';",
      'export const a = op()(async () => 1);',
      'export const b = run(a, {});',
    ),
  },
  {
    name: '[migrate-imports] generated-module imports do not depend on the import style',
    code: 'export const r = flip(write);',
    options: [{ importStyle: 'kit' }],
    errors: [report('autoAddImport', { name: 'flip', source: './migrated/flip.ts' })],
    output: lines("import { flip } from './migrated/flip.ts';", 'export const r = flip(write);'),
  },
  {
    name: '[migrate-imports] an unbound retired name is reported and never imported (runOrThrow)',
    code: 'export const x = runOrThrow(input);',
    errors: [reportAt('retiredName', 1, 18, { name: 'runOrThrow' })],
    output: null,
  },
  {
    name: '[migrate-imports] an unbound retired name is reported and never imported (fromPromise)',
    code: 'export const x = fromPromise(input);',
    errors: [reportAt('retiredName', 1, 18, { name: 'fromPromise' })],
    output: null,
  },
  {
    name: '[migrate-imports] an unbound retired name is reported and never imported (Outcome)',
    code: 'export const x = Outcome(input);',
    errors: [reportAt('retiredName', 1, 18, { name: 'Outcome' })],
    output: null,
  },
  {
    name: '[migrate-imports] an unbound retired name is reported and never imported (lazy)',
    code: 'export const x = lazy(input);',
    errors: [reportAt('retiredName', 1, 18, { name: 'lazy' })],
    output: null,
  },
  {
    name: '[migrate-imports] an unbound retired name is reported and never imported (OpFailure)',
    code: 'export const x = OpFailure(input);',
    errors: [reportAt('retiredName', 1, 18, { name: 'OpFailure' })],
    output: null,
  },
  {
    name: '[migrate-imports] an effect member that no rule maps is reported with its fate and guide link',
    code: 'Effect.partition(xs, f);',
    errors: [reportAt('fallbackMember', 1, 1)],
    output: null,
  },
  {
    name: '[migrate-imports] an import of a module without any automatic path is reported',
    code: "import { Stream } from 'effect';",
    errors: [reportAt('fallbackModule', 1, 10)],
    output: null,
  },
  {
    name: '[migrate-imports] a default import of effect is reported and never fixed',
    code: "import effect from 'effect';",
    errors: [reportAt('fallbackImportShape', 1, 8)],
    output: null,
  },
  {
    name: '[migrate-imports] a re-export from effect is reported without a fix',
    code: "export { Effect } from 'effect';",
    errors: [reportAt('fallbackReExport', 1, 1)],
    output: null,
  },
  {
    name: '[migrate-imports] a subpath module without a rule is reported by module name',
    code: lines(
      "import { Layer } from 'effect/Layer';",
      'export const l = Layer.scoped(Svc, build);',
    ),
    errors: [report('fallbackMember')],
    output: null,
  },
  {
    name: '[migrate-imports] a leading comment attached to the removed import is kept',
    code: lines(
      '// load helpers',
      "import { Effect } from 'effect';",
      'export const k = op()(async () => 6);',
    ),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/core' }),
    ],
    output: lines(
      '// load helpers',
      "import { op } from '@better-effect/core';",
      'export const k = op()(async () => 6);',
    ),
  },
];

runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
