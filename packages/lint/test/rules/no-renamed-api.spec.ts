/*
# Feature: better-effect/no-renamed-api (packages/lint, src/rules/no-renamed-api.ts, table src/kit/renamed-api.ts)

Task T-1503 (session 4, W1). New catalogue row `no-renamed-api` (DL-123, user rule: a rename comes with a codemod mapping), severity error, needs syntax, fix `fix`, engine L1, preset R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/no-renamed-api`. Unit tests are generated from this BDD description.

When core renames a public name, code that was already migrated keeps compiling against the old name until someone rewrites it. This rule is that rewrite. It is driven by one table, `RENAMED_API` in `src/kit/renamed-api.ts`; adding a later rename (`Timeout` in T-1521, import moves in T-1541) is one more row, not a new rule.

Table row shape: `{ module, from, to, kind, decision }`. `module` is the package the name is imported from, `kind` is `value` or `type`, `decision` is the D1 id. The table at the end of T-1503 holds three rows, all from `@better-effect/core` and all decision `DL-123`: `Tagged` to `NamedError` (value), `TaggedError` to `NamedError` (type), `TaggedConstructor` to `NamedErrorConstructor` (type).

Message ids and texts ("what is wrong. Fix: how"):
- `renamedApi`: "`{{from}}` is the old name of `{{to}}`. Fix: write `{{to}}`." Data: `from`, `to`. Reported on the identifier that carries the old name.

What counts as a use of the old name:
- The imported name of an import specifier (value or type, with or without `type` before the specifier) that comes from the table's module.
- Every reference to the local binding of such a specifier when it is not aliased (an aliased import `{ Tagged as T }` only changes the imported name; references through `T` stay).
- The property of a member access on a namespace import of the module (`core.Tagged`).
- The name in a re-export from the module (`export { Tagged } from '@better-effect/core'`).
- A reference is rewritten only where the identifier resolves to that import; a parameter, a local declaration or a class with the same name is left alone.

Fix: every report carries an autofix that replaces just the identifier text. When the new name is already bound in the file by something else, the rule still reports but offers no fix, because the rewrite would change the meaning.

@rule:no-renamed-api @DL-123
Scenario: valid, code that already uses the new names
  Given a file that imports NamedError from the core package and extends it
  Then the rule reports nothing

@rule:no-renamed-api @DL-123
Scenario: valid, a local class called Tagged is not the core export
  Given a file with `class Tagged {}` and no import from the core package
  Then the rule reports nothing

@rule:no-renamed-api @DL-123
Scenario: valid, the same name from another package is left alone
  Given `import { Tagged } from 'some-lib'`
  Then the rule reports nothing

@rule:no-renamed-api @DL-123
Scenario: valid, a table row keeps its own module (Tagged from the schedule package)
  Given `import { Tagged } from '@better-effect/schedule'`
  Then the rule reports nothing

@rule:no-renamed-api @DL-123 @fix:code
Scenario: the value import and its reference are rewritten
  Given `import { Tagged } from '@better-effect/core'` and `class NotFound extends Tagged('NotFound')<{ id: string }> {}`
  When the rule runs
  Then it reports `renamedApi` (from `Tagged`, to `NamedError`) at 1:10 and at 2:24
  And one fix pass gives `NamedError` in both places

@rule:no-renamed-api @DL-123 @fix:code
Scenario: an aliased import changes only the imported name
  Given `import { Tagged as T } from '@better-effect/core'` and `class A extends T('A') {}`
  When the rule runs
  Then it reports `renamedApi` once, at 1:10
  And the fix gives `import { NamedError as T }` and leaves `T('A')` as written

@rule:no-renamed-api @DL-123 @fix:code
Scenario: type imports are rewritten in the import and in every type reference
  Given `import type { TaggedError } from '@better-effect/core'` and `export type Failure = TaggedError<'A'> | TaggedError<'B'>`
  When the rule runs
  Then it reports `renamedApi` (from `TaggedError`, to `NamedError`) at 1:15, 2:23 and 2:42
  And one fix pass gives `NamedError<'A'> | NamedError<'B'>`

@rule:no-renamed-api @DL-123 @fix:code
Scenario: the constructor type gets its own new name
  Given `import type { TaggedConstructor } from '@better-effect/core'` and `export type C = TaggedConstructor<'A'>`
  When the rule runs
  Then it reports `renamedApi` (from `TaggedConstructor`, to `NamedErrorConstructor`) at 1:15 and 2:17
  And the fix writes `NamedErrorConstructor` in both places

@rule:no-renamed-api @DL-123 @fix:code
Scenario: a namespace import is rewritten at the member
  Given `import * as core from '@better-effect/core'` and `class A extends core.Tagged('A') {}`
  When the rule runs
  Then it reports `renamedApi` once, at 2:22 (the property name)
  And the fix gives `core.NamedError('A')`

@rule:no-renamed-api @DL-123 @fix:code
Scenario: other names in the same import are not touched
  Given `import { Tagged, op } from '@better-effect/core'` and `export const t = [Tagged, op]`
  When the rule runs
  Then it reports `renamedApi` at 1:10 and 2:19 only
  And the fix gives `import { NamedError, op }` and `[NamedError, op]`

@rule:no-renamed-api @DL-123 @fix:code
Scenario: a re-export from the core package is rewritten
  Given `export { Tagged } from '@better-effect/core'`
  When the rule runs
  Then it reports `renamedApi` at 1:10 and the fix gives `export { NamedError } from '@better-effect/core'`

@rule:no-renamed-api @DL-123 @fix:code
Scenario: exceptional, a shadowing parameter is not a reference to the import
  Given the core import of Tagged, a function with a parameter called Tagged, and a class that extends the imported Tagged
  When the rule runs
  Then it reports the import (1:10) and the class heritage (3:24) only
  And the parameter and its use in the function body are left as written

@rule:no-renamed-api @DL-123 @fix:none
Scenario: exceptional, the new name is already taken in the file
  Given `import { Tagged } from '@better-effect/core'`, a local `const NamedError = 1`, and `export const t = [Tagged, NamedError]`
  When the rule runs
  Then it reports `renamedApi` at 1:10 and at 3:19
  And it offers no fix, so the source stays as written

@rule:no-renamed-api @DL-123
Scenario: the table holds the DL-123 rows and the DL-114 row
  Given the exported table RENAMED_API
  Then it lists, in this order, Tagged to NamedError (value), TaggedError to NamedError (type) TaggedConstructor to NamedErrorConstructor (type) and Timeout to TimeoutLimitError (value, DL-114, DL-144)
  And every row has module `@better-effect/core`

@rule:no-renamed-api @DL-123
Scenario: the report text names both identifiers
  Given the catalogue message `renamedApi`
  Then its text holds the placeholders `{{from}}` and `{{to}}`

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { messagesOf } from '../../src/catalogue.ts';
import { RENAMED_API } from '../../src/kit/renamed-api.ts';
import { noRenamedApiRule } from '../../src/rules/no-renamed-api.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const CORE = '@better-effect/core';
const value = (at: readonly [number, number]): InvalidCase['errors'][number] =>
  reportAt('renamedApi', at[0], at[1], { from: 'Tagged', to: 'NamedError' });
const typeError = (at: readonly [number, number]): InvalidCase['errors'][number] =>
  reportAt('renamedApi', at[0], at[1], {
    from: 'TaggedError',
    to: 'NamedError',
  });
const typeCtor = (at: readonly [number, number]): InvalidCase['errors'][number] =>
  reportAt('renamedApi', at[0], at[1], {
    from: 'TaggedConstructor',
    to: 'NamedErrorConstructor',
  });

const valid: ValidCase[] = [
  {
    name: '[DL-123] valid, code that already uses the new names',
    code: lines(
      `import { NamedError } from '${CORE}';`,
      `import type { NamedErrorConstructor } from '${CORE}';`,
      "export class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "export type C = NamedErrorConstructor<'NotFound'>;",
    ),
  },
  {
    name: '[DL-123] valid, a local class called Tagged is not the core export',
    code: lines('class Tagged {}', 'export const t = new Tagged();'),
  },
  {
    name: '[DL-123] valid, the same name from another package is left alone',
    code: lines("import { Tagged } from 'some-lib';", 'export const t = Tagged;'),
  },
  {
    name: '[DL-123] valid, a table row keeps its own module (Tagged from the schedule package)',
    code: lines("import { Tagged } from '@better-effect/schedule';", 'export const t = Tagged;'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[DL-123] the value import and its reference are rewritten',
    code: lines(
      `import { Tagged } from '${CORE}';`,
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
    ),
    errors: [value([1, 10]), value([2, 24])],
    output: lines(
      `import { NamedError } from '${CORE}';`,
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
    ),
  },
  {
    name: '[DL-123] an aliased import changes only the imported name',
    code: lines(`import { Tagged as T } from '${CORE}';`, "class A extends T('A') {}"),
    errors: [value([1, 10])],
    output: lines(`import { NamedError as T } from '${CORE}';`, "class A extends T('A') {}"),
  },
  {
    name: '[DL-123] type imports are rewritten in the import and in every type reference',
    code: lines(
      `import type { TaggedError } from '${CORE}';`,
      "export type Failure = TaggedError<'A'> | TaggedError<'B'>;",
    ),
    errors: [typeError([1, 15]), typeError([2, 23]), typeError([2, 42])],
    output: lines(
      `import type { NamedError } from '${CORE}';`,
      "export type Failure = NamedError<'A'> | NamedError<'B'>;",
    ),
  },
  {
    name: '[DL-123] the constructor type gets its own new name',
    code: lines(
      `import type { TaggedConstructor } from '${CORE}';`,
      "export type C = TaggedConstructor<'A'>;",
    ),
    errors: [typeCtor([1, 15]), typeCtor([2, 17])],
    output: lines(
      `import type { NamedErrorConstructor } from '${CORE}';`,
      "export type C = NamedErrorConstructor<'A'>;",
    ),
  },
  {
    name: '[DL-123] a namespace import is rewritten at the member',
    code: lines(`import * as core from '${CORE}';`, "class A extends core.Tagged('A') {}"),
    errors: [value([2, 22])],
    output: lines(`import * as core from '${CORE}';`, "class A extends core.NamedError('A') {}"),
  },
  {
    name: '[DL-123] other names in the same import are not touched',
    code: lines(`import { Tagged, op } from '${CORE}';`, 'export const t = [Tagged, op];'),
    errors: [value([1, 10]), value([2, 19])],
    output: lines(
      `import { NamedError, op } from '${CORE}';`,
      'export const t = [NamedError, op];',
    ),
  },
  {
    name: '[DL-123] a re-export from the core package is rewritten',
    code: `export { Tagged } from '${CORE}';`,
    errors: [value([1, 10])],
    output: `export { NamedError } from '${CORE}';`,
  },
  {
    name: '[DL-123] exceptional, a shadowing parameter is not a reference to the import',
    code: lines(
      `import { Tagged } from '${CORE}';`,
      'export const f = (Tagged: number): number => Tagged + 1;',
      "export class A extends Tagged('A') {}",
    ),
    errors: [value([1, 10]), value([3, 24])],
    output: lines(
      `import { NamedError } from '${CORE}';`,
      'export const f = (Tagged: number): number => Tagged + 1;',
      "export class A extends NamedError('A') {}",
    ),
  },
  {
    name: '[DL-123] exceptional, the new name is already taken in the file',
    code: lines(
      `import { Tagged } from '${CORE}';`,
      'const NamedError = 1;',
      'export const t = [Tagged, NamedError];',
    ),
    errors: [value([1, 10]), value([3, 19])],
    output: null,
  },
];

runRuleCases(
  'no-renamed-api',
  noRenamedApiRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-renamed-api table and text', () => {
  it('[DL-123] the table holds the DL-123 rows and the DL-114 row', () => {
    expect(RENAMED_API.map((row) => [row.from, row.to, row.kind])).toEqual([
      ['Tagged', 'NamedError', 'value'],
      ['TaggedError', 'NamedError', 'type'],
      ['TaggedConstructor', 'NamedErrorConstructor', 'type'],
      ['Timeout', 'TimeoutLimitError', 'value'],
    ]);
    for (const row of RENAMED_API) {
      expect(row.module).toBe(CORE);
      expect(row.decision).toBe(row.from === 'Timeout' ? 'DL-114' : 'DL-123');
    }
  });

  it('[DL-123] the report text names both identifiers', () => {
    const text = messagesOf('no-renamed-api')['renamedApi'] ?? '';
    expect(text).toContain('{{from}}');
    expect(text).toContain('{{to}}');
  });
});
