/*
# Feature: yagni-effect/no-tag-on-data (packages/lint, src/rules/no-tag-on-data.ts)

Task T-908 (lint backlog batch A, REPLAN 2026-11-30). Catalogue row: #10 `no-tag-on-data` (QG-11; S-core-21, D-29), severity warn, needs types, fix none, engine L2, preset S (strict only). Rule name in configs: `@better-effect/no-tag-on-data` (until PT-01 the prefix is `yagni-effect/`). Unit tests are generated from this BDD description. NamedError `@typed`: the rule reads the TypeScript checker.

The tag field is the discriminant of failures (`NamedError(...)` classes, told apart in `recover` and on the wire). A union of plain data shapes should use a `kind` field instead, so a data union is never mistaken for a failure union. The rule finds a type alias that is a union of data objects discriminated by the failure tag key.

Message id and text (catalogue, "what is wrong. Fix: how"):
- `tagOnData`: "A `_tag` union is used for plain data, but `_tag` is for failures. Fix: use a `kind` field for data unions." No data. Reported on the name of the type alias (the identifier after `type`). No fix and no suggestion (renaming the field changes every producer and consumer of the type; the author decides).

Rule contract:
- Judged: a `type` alias declaration (exported or not; generic aliases included) whose declared type, read from the checker, is a union of at least two members where EVERY member is an object type that has a property whose name is in `FAILURE_TAG_KEYS` (`_tag` today, `name` after the DL-58 rename pass, ⚑ LB-03) with a string-literal type, and NO member is an `Error` subtype. A member is an `Error` subtype when it is assignable to `Error` (it has `message` and `name` strings, as every `NamedError` class and every class extending `Error` has).
- Because the checker resolves the members, the members may be object literal types, interfaces, aliases of either or classes declared elsewhere; the report is on the union alias only, never on its members.
- Not judged (no report): an alias that is not a union (a single object with a tag is the shape of one failure), an interface or class declaration (an interface cannot be a union), a union where some member lacks the tag key or has a non-literal tag type (`string`), and a mixed union where any member is an `Error` subtype (conservative: it may be a failure union with an extra member).
- Typed mode only (`@typed`): the rule needs `parserServices.program` and a `TypeChecker` (D-YE-01, D-YE-11: no runtime `typescript` import). Without a program (oxlint, rslint without type info, an untyped ESLint config) the rule's `create` returns `{}`: it reports nothing and does not crash (S-lint-04). The whole-program part of the api-spec text ("a `NamedError` class that never reaches `fail`") needs the whole project and is left to the L3 pass (reserved T-993).
- No options. Same diagnostics in ESLint 10 and rslint (hosts with type information).

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (the source; this rule has no fix, so there is no output block). Positions are 1-based line:column with the text that starts there (`at L:C covering "text"`). Typed scenarios run against the typed fixture project (`packages/lint/test/fixtures/typed`, shims from T-900 provide `NamedError` of `@better-effect/core`).

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-tag-on-data` is enabled at severity warn
  And the file under lint is `src/sample.ts` (typed scenarios: the fixture file `file.ts` of the typed project)
  And the host is ESLint 10 with type information (projectService) or rslint unless a scenario says otherwise
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @S-core-21 @D-29
Scenario: typed: a union of two data objects discriminated by `_tag` is reported on the alias name
  Given type information is available and the source below
  When the rule runs
  Then it reports `tagOnData` at 1:6 covering "Shape"
  And no fix and no suggestion is offered
```
```ts
type Shape = { readonly _tag: 'Circle'; readonly r: number } | { readonly _tag: 'Square'; readonly s: number };
export function area(shape: Shape): number {
  return shape._tag === 'Circle' ? shape.r * shape.r * 3 : shape.s * shape.s;
}
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
Scenario: typed: members declared as interfaces elsewhere are resolved, only the union alias is reported
  Given type information is available and the source below
  When the rule runs
  Then it reports `tagOnData` at 6:13 covering "Layout"
  And it reports nothing for `Row` and `Column`
```
```ts
interface Row {
  readonly _tag: 'Row';
  readonly cells: number;
}
type Column = { readonly _tag: 'Column'; readonly rows: number };
export type Layout = Row | Column;
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
Scenario: typed: a generic alias that is a tagged data union is reported
  Given type information is available and the source below
  When the rule runs
  Then it reports `tagOnData` at 1:6 covering "Maybe"
```
```ts
type Maybe<T> = { readonly _tag: 'Some'; readonly value: T } | { readonly _tag: 'None' };
export function show(m: Maybe<number>): string {
  return m._tag === 'Some' ? String(m.value) : 'none';
}
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
Scenario: typed: a union discriminated by `kind` is valid
  Given type information is available and the source below
  When the rule runs
  Then it reports nothing
```
```ts
type Shape = { readonly kind: 'Circle'; readonly r: number } | { readonly kind: 'Square'; readonly s: number };
export function area(shape: Shape): number {
  return shape.kind === 'Circle' ? shape.r * shape.r * 3 : shape.s * shape.s;
}
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @D-29
Scenario: typed: a union of `NamedError` failure classes and a union of `Error` subclasses with a tag are valid
  Given type information is available and the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}
export type Missing = NotFound | Gone;
class Offline extends Error {
  readonly _tag = 'Offline' as const;
}
class Slow extends Error {
  readonly _tag = 'Slow' as const;
}
export type Network = Offline | Slow;
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
Scenario: typed: a single tagged object, an interface and an interface extending `Error` are valid
  Given type information is available and the source below
  When the rule runs
  Then it reports nothing
```
```ts
export type Circle = { readonly _tag: 'Circle'; readonly r: number };
export interface Square {
  readonly _tag: 'Square';
  readonly s: number;
}
export interface Broken extends Error {
  readonly _tag: 'Broken';
}
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
Scenario: typed: a mixed union with one failure class is not reported
  Given type information is available and the source below
  When the rule runs
  Then it reports nothing, because one member is an `Error` subtype and the union may be a failure union
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export type Lookup = NotFound | { readonly _tag: 'Pending'; readonly since: number };
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
Scenario: typed: a union where a member has no tag or a non-literal tag is not judged
  Given type information is available and the source below
  When the rule runs
  Then it reports nothing
```
```ts
export type Partial = { readonly _tag: 'A'; readonly a: number } | { readonly b: number };
export type Loose = { readonly _tag: string; readonly a: number } | { readonly _tag: 'B'; readonly b: number };
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @S-lint-04
Scenario: exceptional, without a program the rule reports nothing in both hosts and does not crash
  Given no type information (the untyped case table, run in ESLint 10 and in oxlint) and the invalid source of the scenario "typed: a union of two data objects discriminated by `_tag` is reported on the alias name" with a different export name
  When the rule runs
  Then it reports nothing
  And it does not crash
```
```ts
type Figure = { readonly _tag: 'Circle'; readonly r: number } | { readonly _tag: 'Square'; readonly s: number };
export function area(figure: Figure): number {
  return figure._tag === 'Circle' ? figure.r * figure.r * 3 : figure.s * figure.s;
}
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
Scenario: the rule takes no options
  Given no options
  Then the schema accepts the empty option list
  And the schema rejects `{ keys: ['_tag'] }` and `{}` as an option object
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
Scenario: same diagnostics in every host with type information
  Given type information is available (ESLint 10 and rslint) and the source below
  When the rule runs
  Then every typed host reports `tagOnData` at 1:13 covering "Event" with the same message text
  And the untyped oxlint run of the same source reports nothing
```
```ts
export type Event = { readonly _tag: 'Opened'; readonly at: number } | { readonly _tag: 'Closed'; readonly at: number };
```

## H7 addendum (T-1126): failures are told apart by `name`, data by `kind`

Since H7 a failure class carries its discriminant in `name` (a string literal, with `message` next to it), and `_tag` survives only on the wire and in not yet migrated code. Plain data discriminated by `name` is therefore not the rule's business: a `name` field on data is an ordinary field (a person, a file, a plugin all have a name). Only the legacy key `_tag` on a union of plain data still means "this data is dressed as a failure". The message says: data unions use `kind`; failures use `name`. The rule stays type-driven, so computed keys and spread/intersection shapes are judged by the type the checker computes, not by how the source spells the key.

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
Scenario: typed: a union of plain data objects discriminated by a `name` literal is valid
  Given type information is available and the source below
  When the rule runs
  Then it reports nothing, because `name` on data is an ordinary field and not a failure discriminant
```
```ts
export type Plugin = { readonly name: 'alpha'; readonly version: number } | { readonly name: 'beta'; readonly build: string };
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
Scenario: typed: a union of H7 failure classes discriminated by `name` is valid
  Given type information is available and the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Denied extends NamedError('Denied')<{ who: string }> {}
export type Failure = NotFound | Denied;
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
Scenario: typed: a data union that carries both a `name` literal and a legacy `_tag` literal is still reported
  Given type information is available and the source below
  When the rule runs
  Then it reports `tagOnData` at 1:13 covering "Node", because the legacy `_tag` discriminant is on plain data
```
```ts
export type Node = { readonly _tag: 'Leaf'; readonly name: 'leaf' } | { readonly _tag: 'Branch'; readonly name: 'branch' };
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
Scenario: exceptional, typed: a `_tag` key written as a computed key is judged by its resolved type
  Given type information is available and the source below
  When the rule runs
  Then it reports `tagOnData` at 2:13 covering "Token"
```
```ts
const key = '_tag';
export type Token = { readonly [key]: 'Word'; readonly text: string } | { readonly [key]: 'Space' };
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
Scenario: exceptional, typed: members built by intersection with a shared base are judged by the resulting shape
  Given type information is available and the source below
  When the rule runs
  Then it reports `tagOnData` at 2:13 covering "Message"
```
```ts
type Base = { readonly at: number };
export type Message = (Base & { readonly _tag: 'Ping' }) | (Base & { readonly _tag: 'Pong' });
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
Scenario: exceptional, typed: a union of data objects with a `name` literal and a non-literal `_tag` is valid
  Given type information is available and the source below
  When the rule runs
  Then it reports nothing
```
```ts
export type Entry = { readonly _tag: string; readonly name: 'a' } | { readonly _tag: string; readonly name: 'b' };
```

```gherkin
@rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
Scenario: the message names `kind` for data and `name` for failures
  Given the catalogue text of `tagOnData`
  Then it says that the `_tag` union is used for plain data and that errors are told apart by `name`, not `_tag`
  And its fix says to use a `kind` field for data unions
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { messagesOf } from '../../src/catalogue.ts';
import { noTagOnDataRule } from '../../src/rules/no-tag-on-data.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] typed: a union discriminated by `kind` is valid',
    code: lines(
      "type Shape = { readonly kind: 'Circle'; readonly r: number } | { readonly kind: 'Square'; readonly s: number };",
      'export function area(shape: Shape): number {',
      "  return shape.kind === 'Circle' ? shape.r * shape.r * 3 : shape.s * shape.s;",
      '}',
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @D-29
  {
    name: '[no-tag-on-data] typed: a union of `NamedError` failure classes and a union of `Error` subclasses with a tag are valid',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export type Missing = NotFound | Gone;',
      'class Offline extends Error {',
      "  readonly _tag = 'Offline' as const;",
      '}',
      'class Slow extends Error {',
      "  readonly _tag = 'Slow' as const;",
      '}',
      'export type Network = Offline | Slow;',
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] typed: a single tagged object, an interface and an interface extending `Error` are valid',
    code: lines(
      "export type Circle = { readonly _tag: 'Circle'; readonly r: number };",
      'export interface Square {',
      "  readonly _tag: 'Square';",
      '  readonly s: number;',
      '}',
      'export interface Broken extends Error {',
      "  readonly _tag: 'Broken';",
      '}',
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] typed: a mixed union with one failure class is not reported',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "export type Lookup = NotFound | { readonly _tag: 'Pending'; readonly since: number };",
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] typed: a union where a member has no tag or a non-literal tag is not judged',
    code: lines(
      "export type Partial = { readonly _tag: 'A'; readonly a: number } | { readonly b: number };",
      "export type Loose = { readonly _tag: string; readonly a: number } | { readonly _tag: 'B'; readonly b: number };",
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  {
    name: '[no-tag-on-data] typed: a union of plain data objects discriminated by a `name` literal is valid',
    code: lines(
      "export type Plugin = { readonly name: 'alpha'; readonly version: number } | { readonly name: 'beta'; readonly build: string };",
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  {
    name: '[no-tag-on-data] typed: a union of H7 failure classes discriminated by `name` is valid',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Denied extends NamedError('Denied')<{ who: string }> {}",
      'export type Failure = NotFound | Denied;',
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  {
    name: '[no-tag-on-data] exceptional, typed: a union of data objects with a `name` literal and a non-literal `_tag` is valid',
    code: lines(
      "export type Entry = { readonly _tag: string; readonly name: 'a' } | { readonly _tag: string; readonly name: 'b' };",
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @S-core-21 @D-29
  {
    name: '[no-tag-on-data] typed: a union of two data objects discriminated by `_tag` is reported on the alias name',
    code: lines(
      "type Shape = { readonly _tag: 'Circle'; readonly r: number } | { readonly _tag: 'Square'; readonly s: number };",
      'export function area(shape: Shape): number {',
      "  return shape._tag === 'Circle' ? shape.r * shape.r * 3 : shape.s * shape.s;",
      '}',
    ),
    errors: [reportAt('tagOnData', 1, 6)],
    output: null,
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] typed: members declared as interfaces elsewhere are resolved, only the union alias is reported',
    code: lines(
      'interface Row {',
      "  readonly _tag: 'Row';",
      '  readonly cells: number;',
      '}',
      "type Column = { readonly _tag: 'Column'; readonly rows: number };",
      'export type Layout = Row | Column;',
    ),
    errors: [reportAt('tagOnData', 6, 13)],
    output: null,
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] typed: a generic alias that is a tagged data union is reported',
    code: lines(
      "type Maybe<T> = { readonly _tag: 'Some'; readonly value: T } | { readonly _tag: 'None' };",
      'export function show(m: Maybe<number>): string {',
      "  return m._tag === 'Some' ? String(m.value) : 'none';",
      '}',
    ),
    errors: [reportAt('tagOnData', 1, 6)],
    output: null,
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] same diagnostics in every host with type information',
    code: lines(
      "export type Event = { readonly _tag: 'Opened'; readonly at: number } | { readonly _tag: 'Closed'; readonly at: number };",
    ),
    errors: [reportAt('tagOnData', 1, 13)],
    output: null,
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  {
    name: '[no-tag-on-data] typed: a data union that carries both a `name` literal and a legacy `_tag` literal is still reported',
    code: lines(
      "export type Node = { readonly _tag: 'Leaf'; readonly name: 'leaf' } | { readonly _tag: 'Branch'; readonly name: 'branch' };",
    ),
    errors: [reportAt('tagOnData', 1, 13)],
    output: null,
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  {
    name: '[no-tag-on-data] exceptional, typed: a `_tag` key written as a computed key is judged by its resolved type',
    code: lines(
      "const key = '_tag';",
      "export type Token = { readonly [key]: 'Word'; readonly text: string } | { readonly [key]: 'Space' };",
    ),
    errors: [reportAt('tagOnData', 2, 13)],
    output: null,
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  {
    name: '[no-tag-on-data] exceptional, typed: members built by intersection with a shared base are judged by the resulting shape',
    code: lines(
      'type Base = { readonly at: number };',
      "export type Message = (Base & { readonly _tag: 'Ping' }) | (Base & { readonly _tag: 'Pong' });",
    ),
    errors: [reportAt('tagOnData', 2, 13)],
    output: null,
  },
];

// Typed table: ESLint only, against the typed fixture project (type information through projectService).
runRuleCases(
  'no-tag-on-data',
  noTagOnDataRule,
  { valid, invalid },
  { hosts: ['eslint'], typed: true },
);

// Untyped table, both hosts: no program, so the rule reports nothing and does not crash (S-lint-04).
const untypedValid: ValidCase[] = [
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @S-lint-04
  {
    name: '[no-tag-on-data] exceptional, without a program the rule reports nothing in both hosts and does not crash',
    code: lines(
      "type Figure = { readonly _tag: 'Circle'; readonly r: number } | { readonly _tag: 'Square'; readonly s: number };",
      'export function area(figure: Figure): number {',
      "  return figure._tag === 'Circle' ? figure.r * figure.r * 3 : figure.s * figure.s;",
      '}',
    ),
  },
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  {
    name: '[no-tag-on-data] same diagnostics in every host with type information: untyped hosts report nothing',
    code: lines(
      "export type Event = { readonly _tag: 'Opened'; readonly at: number } | { readonly _tag: 'Closed'; readonly at: number };",
    ),
  },
];

runRuleCases(
  'no-tag-on-data (untyped)',
  noTagOnDataRule,
  { valid: untypedValid, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-tag-on-data options', () => {
  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11
  it('[no-tag-on-data] the rule takes no options: the empty list is accepted', () => {
    expect(acceptsOptions('no-tag-on-data', noTagOnDataRule, [])).toBe(true);
  });
  it('[no-tag-on-data] the rule takes no options: any option object is rejected', () => {
    expect(acceptsOptions('no-tag-on-data', noTagOnDataRule, [{ keys: ['_tag'] }])).toBe(false);
    expect(acceptsOptions('no-tag-on-data', noTagOnDataRule, [{}])).toBe(false);
  });

  // @rule:no-tag-on-data @phase3 @catalogue:10 @fix:none @typed @QG-11 @DL-58
  it('[no-tag-on-data] the message names `kind` for data and `name` for failures', () => {
    const text = messagesOf('no-tag-on-data')['tagOnData'];
    expect(text).toContain('`_tag` union is used for plain data');
    expect(text).toContain('`name`, not `_tag`');
    expect(text).toContain('use a `kind` field for data unions');
  });
});
