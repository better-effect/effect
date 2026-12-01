/*
# Feature: yagni-effect/no-duplicate-error-name (packages/lint, src/rules/no-duplicate-error-name.ts)

Task T-904 (lint backlog batch A, REPLAN 2026-11-30). Catalogue row: #4 `no-duplicate-error-name` (QG-10 G1; S-core-18, S-core-20, D-29, D-37), severity error, needs syntax, fix none, engine L1 + L3, preset R. Rule name in configs: `@better-effect/no-duplicate-error-name` (until PT-01 the prefix is `yagni-effect/`). Unit tests are generated from this BDD description.

H7 update, task T-1123 (DL-58 C4, PC-118, DV-35; lint-and-tooling-plan row 4): a failure is now told apart by the platform `name` field, and `NamedError('X')` sets `name` to `'X'`. The rule keeps judging the `NamedError` argument, which is the `name`. Because `name` is the field every `Error` already has, a tag can now also collide with a name the platform or core gives to its own errors; those names are reserved (see Rule contract). Scenarios marked `@H7` are new in this update; the earlier scenarios keep their ids.

A failure is told apart by its `name`, on the wire and in `recover`; the tag given to `NamedError(...)` is that `name`. When two failure classes carry the same `name` string they merge there, whatever their class names are. The rule finds the second class. In one file the check is exact. Across files it is editor feedback: the rule remembers the tags of the files linted earlier in the same process (kit `program-registry`, S-lint-05); the authority is the whole-program pass of `better-effect check` (not built in this wave, reserved T-993).

Message id and text (catalogue, "what is wrong. Fix: how"):
- `duplicateTag`: "Two failure classes carry the same `name` string, so they merge in `recover` and on the wire. Fix: rename one class; the `name` equals the class name." Data `{ tag, other }`: `tag` is the duplicated string, `other` is `<file>:<line>` of the first class that registered it (path relative to the lint root with forward slashes, the line of that class declaration), or the owner of a reserved name: `platform` or `@better-effect/core`. The text has no placeholder; the data is for the spec and for `--format json` consumers. Reported on the tag literal (the argument of `NamedError(...)`) of the later class. No fix, no suggestion (renaming a tag changes the wire shape; the owner of the rename is `no-name-class-mismatch`).

Rule contract:
- Judged: `class X extends NamedError(<literal>)` (declaration or class expression) where `NamedError` is imported from `@better-effect/core` (alias aware; kit failure-tag `taggedClasses`). The literal is a string literal or a template literal without substitutions. A `NamedError` of another library, a non-literal tag (`NamedError(name)`, a template with substitutions, a spread argument, a computed member read, no argument at all) and a class that only extends another judged class are not judged.
- Only the `NamedError` argument counts. Members of the class body are not read: a legacy `_tag` member or a `name` member neither adds a second tag nor hides the `NamedError` one (a member that disagrees with the argument is the business of `no-name-class-mismatch`). A class that does not extend core `NamedError` is not judged, whatever `name` it declares. Reads such as `e.name === 'NotFound'` are never reports.
- Reserved names (H7): a tag equal to a name that an error of the platform or of core already carries is reported on its first use, with `other` naming the owner. `platform`: `Error`, `EvalError`, `RangeError`, `ReferenceError`, `SyntaxError`, `TypeError`, `URIError`, `AggregateError` (the standard error classes) and `AbortError`, `TimeoutError` (the names of the reasons an aborted or timed-out signal carries). `@better-effect/core`: `TimeoutLimitError` (the failure of `timeout`) and `AbandonedWork` (the defect of abandoned work). The match is exact and case-sensitive. Reserved names are not entered in the registry, so every class that uses one is reported.
- Registration order: classes of a file are registered in source order, files in the order the process lints them. The first registered location of a tag is the owner; every later class with the same tag in the same registry key is reported, each with `other` pointing at the owner (three classes with one tag give two reports, both naming the first).
- Re-linting a file (an editor re-run) first drops that file's previous entries, so a file never collides with its own earlier run and a renamed tag frees the old one.
- Option `scope` (`'package' | 'workspace'`, default exported constant `DEFAULT_UNIQUE_TAG_SCOPE = 'package'`): the registry key is the directory of the nearest `package.json` above the file (`package`) or one key for everything (`workspace`). The lookup probes the directory tree and reads no file content (⚑ LB-20, a reading of S-lint-01); a file with no `package.json` above it shares the key of every other such file.
- Engine note: the registry lives in the lint process. ESLint 10 keeps it between files of one run; oxlint with several workers and rslint may lint files in separate processes, so the cross-file scenarios run in ESLint 10 only (the spec drives one `Linter` for several files and resets the registry in `beforeEach`). In-file scenarios are identical in every host.
- Syntax only; `@typed` does not apply.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks. A scenario with several files lists them in lint order; `in block N` names the block a position belongs to. Positions are 1-based line:column with the text that starts there (`at L:C covering "text"`). Sources carry the `NamedError` import because the rule only judges `NamedError` imported from core.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-duplicate-error-name` is enabled at severity error
  And the file under lint is `src/sample.ts` unless a scenario names files
  And the host is any of oxlint, ESLint 10 or rslint unless a scenario says ESLint 10 only
  And the option `scope` is `package` unless a scenario says otherwise
  And the registry is empty at the start of every scenario
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-core-18 @D-29
Scenario: two classes in one file with the same tag: the second tag literal is reported
  Given the source below
  When the rule runs
  Then it reports `duplicateTag` at 3:41 covering "'NotFound'" with data `{ tag: 'NotFound', other: 'src/sample.ts:2' }`
  And no fix and no suggestion is offered
```
```ts
import { NamedError } from '@better-effect/core';
export class NotFound extends NamedError('NotFound')<{ id: string }> {}
export class Missing extends NamedError('NotFound')<{ path: string }> {}
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-core-20
Scenario: three classes with one tag give two reports, both naming the first class
  Given the source below
  When the rule runs
  Then it reports `duplicateTag` at 3:38 covering "'Gone'" with data `{ tag: 'Gone', other: 'src/sample.ts:2' }`
  And it reports `duplicateTag` at 4:38 covering "'Gone'" with data `{ tag: 'Gone', other: 'src/sample.ts:2' }`
```
```ts
import { NamedError } from '@better-effect/core';
export class Gone extends NamedError('Gone')<{}> {}
export class Away extends NamedError('Gone')<{}> {}
export class Left extends NamedError('Gone')<{}> {}
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
Scenario: an aliased import and a class expression are judged like the plain form
  Given the source below
  When the rule runs
  Then it reports `duplicateTag` at 3:44 covering "'Busy'" with data `{ tag: 'Busy', other: 'src/sample.ts:2' }`
```
```ts
import { NamedError as Failure } from '@better-effect/core';
export class Busy extends Failure('Busy')<{}> {}
export const Other = class extends Failure('Busy')<{}> {};
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
Scenario: a template literal without substitutions counts as a literal tag
  Given the source below
  When the rule runs
  Then it reports `duplicateTag` at 3:39 covering "`Busy`" with data `{ tag: 'Busy', other: 'src/sample.ts:2' }`
```
```ts
import { NamedError } from '@better-effect/core';
export class Busy extends NamedError('Busy')<{}> {}
export class Other extends NamedError(`Busy`)<{}> {}
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
Scenario: valid, different tags, and a NamedError of another library
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from '@better-effect/core';
import { NamedError as Foreign } from 'some-other-library';
export class NotFound extends NamedError('NotFound')<{}> {}
export class Gone extends NamedError('Gone')<{}> {}
export class Alien extends Foreign('NotFound')<{}> {}
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
Scenario: exceptional, a tag that is not a literal is skipped, no report and no crash
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from '@better-effect/core';
declare const name: 'Dynamic';
export class First extends NamedError('First')<{}> {}
export class Second extends NamedError(name)<{}> {}
export class Third extends NamedError(`First${name}`)<{}> {}
export class Fourth extends NamedError(name)<{}> {}
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-05
Scenario: cross-file, the same tag in `src/a.ts` and then `src/b.ts` is reported in the second file (ESLint 10 only)
  Given the files below, linted in this order in one process with an empty registry: block 1 is `src/a.ts`, block 2 is `src/b.ts`
  When the rule runs on both files
  Then linting block 1 reports nothing
  And linting block 2 reports `duplicateTag` at 2:39 covering "'Shared'" in block 2 with data `{ tag: 'Shared', other: 'src/a.ts:2' }`
```
```ts
import { NamedError } from '@better-effect/core';
export class Shared extends NamedError('Shared')<{}> {}
```
```ts
import { NamedError } from '@better-effect/core';
export class Clash extends NamedError('Shared')<{ why: string }> {}
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-05
Scenario: valid, linting the same file again does not collide with its own earlier entry (ESLint 10 only)
  Given the file below is linted twice in one process with the same text
  When the rule runs on both passes
  Then neither pass reports anything
```
```ts
import { NamedError } from '@better-effect/core';
export class Retry extends NamedError('Retry')<{}> {}
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-05
Scenario: exceptional, a tag renamed in an earlier file frees the old tag (ESLint 10 only)
  Given the files below, linted in this order in one process: block 1 and block 2 are two passes over `src/a.ts` (the second pass renames the tag), block 3 is `src/b.ts`
  When the rule runs on the three passes
  Then no pass reports anything, because the second pass of `src/a.ts` dropped the entry for `'Old'`
```
```ts
import { NamedError } from '@better-effect/core';
export class Name extends NamedError('Old')<{}> {}
```
```ts
import { NamedError } from '@better-effect/core';
export class Name extends NamedError('Name')<{}> {}
```
```ts
import { NamedError } from '@better-effect/core';
export class Other extends NamedError('Old')<{}> {}
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-01 @⚑LB-20
Scenario: scope `package`, the same tag in two different packages is not reported (ESLint 10 only)
  Given a workspace with two folders that each hold a `package.json`: `pkg-a/package.json` and `pkg-b/package.json`
  And the files below, linted in this order: block 1 is `pkg-a/src/a.ts`, block 2 is `pkg-b/src/b.ts`
  When the rule runs with the default `scope`
  Then neither file reports anything
```
```ts
import { NamedError } from '@better-effect/core';
export class Shared extends NamedError('Shared')<{}> {}
```
```ts
import { NamedError } from '@better-effect/core';
export class Clash extends NamedError('Shared')<{}> {}
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-01 @⚑LB-20
Scenario: scope `workspace`, the same two files collide (ESLint 10 only)
  Given the same workspace and file order as the scenario "scope `package`, the same tag in two different packages is not reported"
  And the option `scope` is `workspace`
  When the rule runs
  Then linting block 1 reports nothing
  And linting block 2 reports `duplicateTag` at 2:39 covering "'Shared'" in block 2 with data `{ tag: 'Shared', other: 'pkg-a/src/a.ts:2' }`
```
```ts
import { NamedError } from '@better-effect/core';
export class Shared extends NamedError('Shared')<{}> {}
```
```ts
import { NamedError } from '@better-effect/core';
export class Clash extends NamedError('Shared')<{}> {}
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
Scenario: the option schema accepts the two scopes and rejects anything else
  Given the option objects `{}`, `{ scope: 'package' }` and `{ scope: 'workspace' }`
  Then the schema accepts all three
  And the schema rejects `{ scope: 'repo' }`, `{ scope: 1 }` and `{ unknown: true }`
```

```gherkin
@rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
Scenario: same output in all hosts (in-file case)
  Given the source below
  When the rule runs
  Then oxlint, ESLint 10 and rslint report `duplicateTag` at 4:38 covering "'Slow'" with the same message text and data `{ tag: 'Slow', other: 'src/sample.ts:3' }`
```
```ts
import { NamedError } from '@better-effect/core';

export class Slow extends NamedError('Slow')<{ ms: number }> {}
export class Late extends NamedError('Slow')<{ ms: number }> {}
```

```gherkin
@rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58 @PC-118 @DV-35
Scenario: H7, a tag equal to a standard platform error name is reported, naming the platform
  Given the source below
  When the rule runs
  Then it reports `duplicateTag` at 2:42 covering "'TypeError'" with data `{ tag: 'TypeError', other: 'platform' }`
  And it reports `duplicateTag` at 3:41 covering "'AbortError'" with data `{ tag: 'AbortError', other: 'platform' }`
  And no fix and no suggestion is offered
```
```ts
import { NamedError } from '@better-effect/core';
export class BadInput extends NamedError('TypeError')<{ field: string }> {}
export class Aborted extends NamedError('AbortError')<{}> {}
```

```gherkin
@rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58 @PC-118 @DV-35
Scenario: H7, a tag equal to a core error name is reported on every use, naming core
  Given the source below
  When the rule runs
  Then it reports `duplicateTag` at 2:38 covering "'TimeoutLimitError'" with data `{ tag: 'TimeoutLimitError', other: '@better-effect/core' }`
  And it reports `duplicateTag` at 3:38 covering "'TimeoutLimitError'" with data `{ tag: 'TimeoutLimitError', other: '@better-effect/core' }`
  And it reports `duplicateTag` at 4:39 covering "'AbandonedWork'" with data `{ tag: 'AbandonedWork', other: '@better-effect/core' }`
```
```ts
import { NamedError } from '@better-effect/core';
export class Slow extends NamedError('TimeoutLimitError')<{ ms: number }> {}
export class Late extends NamedError('TimeoutLimitError')<{ ms: number }> {}
export class Stuck extends NamedError('AbandonedWork')<{}> {}
```

```gherkin
@rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58 @PC-118
Scenario: H7 legacy fixture, two classes with one `NamedError` name are still reported when their legacy `_tag` members differ
  Given the source below
  When the rule runs
  Then it reports `duplicateTag` at 3:41 covering "'NotFound'" with data `{ tag: 'NotFound', other: 'src/sample.ts:2' }`
```
```ts
import { NamedError } from '@better-effect/core';
export class NotFound extends NamedError('NotFound')<{}> { readonly _tag = 'NotFound'; }
export class Missing extends NamedError('NotFound')<{}> { readonly _tag = 'Missing'; }
```

```gherkin
@rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58 @PC-118
Scenario: H7 valid, only the `NamedError` argument counts: members, plain errors and `e.name` reads are silent
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from '@better-effect/core';
export class NotFound extends NamedError('NotFound')<{ id: string }> {}
export class Legacy extends NamedError('Legacy')<{}> { readonly _tag = 'NotFound'; }
export class Renamed extends NamedError('Renamed')<{}> { override readonly name = 'NotFound'; }
export class Plain extends Error { override readonly name = 'NotFound'; }
export class Typed extends Error { override readonly name = 'TypeError'; }
export const isNotFound = (e: { readonly name: string }): boolean => e.name === 'NotFound';
```

```gherkin
@rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58
Scenario: H7 valid, names that only resemble a reserved name are not reserved
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from '@better-effect/core';
import { NamedError as Foreign } from 'some-other-library';
export class Waited extends NamedError('TimeoutReached')<{}> {}
export class Lower extends NamedError('typeerror')<{}> {}
export class Wrapped extends NamedError('MyError')<{}> {}
export class Alien extends Foreign('TimeoutLimitError')<{}> {}
```

```gherkin
@rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7
Scenario: H7 exceptional, a spread, a computed member read or a missing argument is skipped, no report and no crash
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from '@better-effect/core';
declare const names: readonly ['Spread'];
declare const table: { readonly Key: 'Key' };
export class First extends NamedError(...names)<{}> {}
export class Second extends NamedError()<{}> {}
export class Third extends NamedError(table['Key'])<{}> {}
export class Fourth extends NamedError(...names)<{}> {}
export class Fifth extends NamedError(table['Key'])<{}> {}
```

Unit tests are generated from this BDD description.
*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { resetRegistries } from '../../src/kit/program-registry.ts';
import { noDuplicateErrorNameRule } from '../../src/rules/no-duplicate-error-name.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
  {
    name: '[no-duplicate-error-name] valid, different tags, and a NamedError of another library',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "import { NamedError as Foreign } from 'some-other-library';",
      "export class NotFound extends NamedError('NotFound')<{}> {}",
      "export class Gone extends NamedError('Gone')<{}> {}",
      "export class Alien extends Foreign('NotFound')<{}> {}",
    ),
    filename: 'src/sample.ts',
  },
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
  {
    name: '[no-duplicate-error-name] exceptional, a tag that is not a literal is skipped, no report and no crash',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "declare const name: 'Dynamic';",
      "export class First extends NamedError('First')<{}> {}",
      'export class Second extends NamedError(name)<{}> {}',
      'export class Third extends NamedError(`First${name}`)<{}> {}',
      'export class Fourth extends NamedError(name)<{}> {}',
    ),
    filename: 'src/sample.ts',
  },
  // @rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58 @PC-118
  {
    name: '[no-duplicate-error-name] H7 valid, only the `NamedError` argument counts: members, plain errors and `e.name` reads are silent',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "export class Legacy extends NamedError('Legacy')<{}> { readonly _tag = 'NotFound'; }",
      "export class Renamed extends NamedError('Renamed')<{}> { override readonly name = 'NotFound'; }",
      "export class Plain extends Error { override readonly name = 'NotFound'; }",
      "export class Typed extends Error { override readonly name = 'TypeError'; }",
      "export const isNotFound = (e: { readonly name: string }): boolean => e.name === 'NotFound';",
    ),
    filename: 'src/sample.ts',
  },
  // @rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58
  {
    name: '[no-duplicate-error-name] H7 valid, names that only resemble a reserved name are not reserved',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "import { NamedError as Foreign } from 'some-other-library';",
      "export class Waited extends NamedError('TimeoutReached')<{}> {}",
      "export class Lower extends NamedError('typeerror')<{}> {}",
      "export class Wrapped extends NamedError('MyError')<{}> {}",
      "export class Alien extends Foreign('TimeoutLimitError')<{}> {}",
    ),
    filename: 'src/sample.ts',
  },
  // @rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7
  {
    name: '[no-duplicate-error-name] H7 exceptional, a spread, a computed member read or a missing argument is skipped, no report and no crash',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "declare const names: readonly ['Spread'];",
      "declare const table: { readonly Key: 'Key' };",
      'export class First extends NamedError(...names)<{}> {}',
      'export class Second extends NamedError()<{}> {}',
      "export class Third extends NamedError(table['Key'])<{}> {}",
      'export class Fourth extends NamedError(...names)<{}> {}',
      "export class Fifth extends NamedError(table['Key'])<{}> {}",
    ),
    filename: 'src/sample.ts',
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-core-18 @D-29
  {
    name: '[no-duplicate-error-name] two classes in one file with the same tag: the second tag literal is reported',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "export class Missing extends NamedError('NotFound')<{ path: string }> {}",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 3, 41, {
        tag: 'NotFound',
        other: 'src/sample.ts:2',
      }),
    ],
    output: null,
  },
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-core-20
  {
    name: '[no-duplicate-error-name] three classes with one tag give two reports, both naming the first class',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class Gone extends NamedError('Gone')<{}> {}",
      "export class Away extends NamedError('Gone')<{}> {}",
      "export class Left extends NamedError('Gone')<{}> {}",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 3, 38, {
        tag: 'Gone',
        other: 'src/sample.ts:2',
      }),
      reportAt('duplicateTag', 4, 38, {
        tag: 'Gone',
        other: 'src/sample.ts:2',
      }),
    ],
    output: null,
  },
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
  {
    name: '[no-duplicate-error-name] an aliased import and a class expression are judged like the plain form',
    code: lines(
      "import { NamedError as Failure } from '@better-effect/core';",
      "export class Busy extends Failure('Busy')<{}> {}",
      "export const Other = class extends Failure('Busy')<{}> {};",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 3, 44, {
        tag: 'Busy',
        other: 'src/sample.ts:2',
      }),
    ],
    output: null,
  },
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
  {
    name: '[no-duplicate-error-name] a template literal without substitutions counts as a literal tag',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class Busy extends NamedError('Busy')<{}> {}",
      'export class Other extends NamedError(`Busy`)<{}> {}',
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 3, 39, {
        tag: 'Busy',
        other: 'src/sample.ts:2',
      }),
    ],
    output: null,
  },
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
  {
    name: '[no-duplicate-error-name] same output in all hosts (in-file case)',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      '',
      "export class Slow extends NamedError('Slow')<{ ms: number }> {}",
      "export class Late extends NamedError('Slow')<{ ms: number }> {}",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 4, 38, {
        tag: 'Slow',
        other: 'src/sample.ts:3',
      }),
    ],
    output: null,
  },
  // @rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58 @PC-118 @DV-35
  {
    name: '[no-duplicate-error-name] H7, a tag equal to a standard platform error name is reported, naming the platform',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class BadInput extends NamedError('TypeError')<{ field: string }> {}",
      "export class Aborted extends NamedError('AbortError')<{}> {}",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 2, 42, { tag: 'TypeError', other: 'platform' }),
      reportAt('duplicateTag', 3, 41, { tag: 'AbortError', other: 'platform' }),
    ],
    output: null,
  },
  // @rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58 @PC-118 @DV-35
  {
    name: '[no-duplicate-error-name] H7, a tag equal to a core error name is reported on every use, naming core',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class Slow extends NamedError('TimeoutLimitError')<{ ms: number }> {}",
      "export class Late extends NamedError('TimeoutLimitError')<{ ms: number }> {}",
      "export class Stuck extends NamedError('AbandonedWork')<{}> {}",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 2, 38, {
        tag: 'TimeoutLimitError',
        other: '@better-effect/core',
      }),
      reportAt('duplicateTag', 3, 38, {
        tag: 'TimeoutLimitError',
        other: '@better-effect/core',
      }),
      reportAt('duplicateTag', 4, 39, {
        tag: 'AbandonedWork',
        other: '@better-effect/core',
      }),
    ],
    output: null,
  },
  // @rule:no-duplicate-error-name @catalogue:4 @fix:none @QG-10 @H7 @DL-58 @PC-118
  {
    name: '[no-duplicate-error-name] H7 legacy fixture, two classes with one `NamedError` name are still reported when their legacy `_tag` members differ',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "export class NotFound extends NamedError('NotFound')<{}> { readonly _tag = 'NotFound'; }",
      "export class Missing extends NamedError('NotFound')<{}> { readonly _tag = 'Missing'; }",
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('duplicateTag', 3, 41, {
        tag: 'NotFound',
        other: 'src/sample.ts:2',
      }),
    ],
    output: null,
  },
];

beforeEach(() => {
  resetRegistries();
});

runRuleCases(
  'no-duplicate-error-name',
  noDuplicateErrorNameRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

// Cross-file scenarios: ESLint 10 only. One Linter lints several files in order; the registry of the kit
// lives in the process and is reset before every test.
interface Pass {
  readonly file: string;
  readonly code: string;
}

function lintPasses(
  passes: readonly Pass[],
  options: readonly unknown[],
  cwd: string = process.cwd(),
): string[][] {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-harness' },
    rules: { 'no-duplicate-error-name': noDuplicateErrorNameRule },
  });
  const eslintRule = plugin.rules['no-duplicate-error-name'] as unknown as Rule.RuleModule;
  const linter = new Linter({ cwd });
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { h: { rules: { 'no-duplicate-error-name': eslintRule } } },
      rules: { 'h/no-duplicate-error-name': ['error', ...options] },
    },
  ];
  return passes.map((pass) =>
    linter
      .verify(pass.code, config, { filename: pass.file })
      .map((message) =>
        [
          message.messageId ?? message.message,
          '@',
          String(message.line),
          ':',
          String(message.column),
        ].join(''),
      ),
  );
}

const sharedA = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Shared extends NamedError('Shared')<{}> {}",
);
const sharedB = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Clash extends NamedError('Shared')<{ why: string }> {}",
);
const retry = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Retry extends NamedError('Retry')<{}> {}",
);
const oldName = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Name extends NamedError('Old')<{}> {}",
);
const newName = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Name extends NamedError('Name')<{}> {}",
);
const oldOther = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Other extends NamedError('Old')<{}> {}",
);
const pkgA = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Shared extends NamedError('Shared')<{}> {}",
);
const pkgB = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Clash extends NamedError('Shared')<{}> {}",
);

describe('no-duplicate-error-name cross-file (eslint)', () => {
  const roots: string[] = [];
  beforeEach(() => {
    resetRegistries();
  });
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  const workspace = (): string => {
    const root = mkdtempSync(join(tmpdir(), 'no-duplicate-error-name-'));
    roots.push(root);
    for (const folder of ['pkg-a', 'pkg-b']) {
      mkdirSync(join(root, folder, 'src'), { recursive: true });
      writeFileSync(join(root, folder, 'package.json'), '{}');
    }
    return root;
  };

  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-05
  it('[no-duplicate-error-name] cross-file, the same tag in `src/a.ts` and then `src/b.ts` is reported in the second file (ESLint 10 only)', () => {
    const results = lintPasses(
      [
        { file: 'src/a.ts', code: sharedA },
        { file: 'src/b.ts', code: sharedB },
      ],
      [],
    );
    expect(results).toEqual([[], ['duplicateTag@2:39']]);
  });

  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-05
  it('[no-duplicate-error-name] valid, linting the same file again does not collide with its own earlier entry (ESLint 10 only)', () => {
    const results = lintPasses(
      [
        { file: 'src/a.ts', code: retry },
        { file: 'src/a.ts', code: retry },
      ],
      [],
    );
    expect(results).toEqual([[], []]);
  });

  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-05
  it('[no-duplicate-error-name] exceptional, a tag renamed in an earlier file frees the old tag (ESLint 10 only)', () => {
    const results = lintPasses(
      [
        { file: 'src/a.ts', code: oldName },
        { file: 'src/a.ts', code: newName },
        { file: 'src/b.ts', code: oldOther },
      ],
      [],
    );
    expect(results).toEqual([[], [], []]);
  });

  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-01 @⚑LB-20
  it('[no-duplicate-error-name] scope `package`, the same tag in two different packages is not reported (ESLint 10 only)', () => {
    const root = workspace();
    const results = lintPasses(
      [
        { file: join(root, 'pkg-a', 'src', 'a.ts'), code: pkgA },
        { file: join(root, 'pkg-b', 'src', 'b.ts'), code: pkgB },
      ],
      [],
      root,
    );
    expect(results).toEqual([[], []]);
  });

  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10 @S-lint-01 @⚑LB-20
  it('[no-duplicate-error-name] scope `workspace`, the same two files collide (ESLint 10 only)', () => {
    const root = workspace();
    const results = lintPasses(
      [
        { file: join(root, 'pkg-a', 'src', 'a.ts'), code: pkgA },
        { file: join(root, 'pkg-b', 'src', 'b.ts'), code: pkgB },
      ],
      [{ scope: 'workspace' }],
      root,
    );
    expect(results).toEqual([[], ['duplicateTag@2:39']]);
  });
});

describe('no-duplicate-error-name options', () => {
  // @rule:no-duplicate-error-name @phase3 @catalogue:4 @fix:none @QG-10
  it('[no-duplicate-error-name] the option schema accepts the two scopes', () => {
    expect(acceptsOptions('no-duplicate-error-name', noDuplicateErrorNameRule, [{}])).toBe(true);
    expect(
      acceptsOptions('no-duplicate-error-name', noDuplicateErrorNameRule, [{ scope: 'package' }]),
    ).toBe(true);
    expect(
      acceptsOptions('no-duplicate-error-name', noDuplicateErrorNameRule, [{ scope: 'workspace' }]),
    ).toBe(true);
  });
  it('[no-duplicate-error-name] the option schema rejects anything else', () => {
    expect(
      acceptsOptions('no-duplicate-error-name', noDuplicateErrorNameRule, [{ scope: 'repo' }]),
    ).toBe(false);
    expect(
      acceptsOptions('no-duplicate-error-name', noDuplicateErrorNameRule, [{ scope: 1 }]),
    ).toBe(false);
    expect(
      acceptsOptions('no-duplicate-error-name', noDuplicateErrorNameRule, [{ unknown: true }]),
    ).toBe(false);
  });
});
