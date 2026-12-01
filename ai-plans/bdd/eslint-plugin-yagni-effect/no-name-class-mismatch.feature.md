# Feature: yagni-effect/no-name-class-mismatch (packages/lint, src/rules/no-name-class-mismatch.ts)

Task T-787 (phase 3 re-plan, REPLAN §2 row 16; renamed from `error-extends-tagged`, supersedes its feature file). Catalogue row: #9 `no-name-class-mismatch` (QG-10 G1, QG-02), severity error, needs syntax, letter R. Rule name in configs: `@better-effect/no-name-class-mismatch` (until PT-01 the package prefix is `yagni-effect/`). Updated by T-1125 (H7: DL-58 C4, PC-118, DV-35; lint-and-tooling-plan.md row 9); decision #63 / PT-14 keeps the fix kind `suggestion`. Unit tests are generated from this BDD description.

A failure class that extends `NamedError(name)` from `@better-effect/core` must pass its own class name, because in H7 that string IS the failure's `name` (DL-58 C4: failures are told apart by the platform field `name`, there is no second discriminant; the wire form is `{ name, ...fields }`). When the two differ, logs print one name and `e.name` / `switch (e.name)` / `recover(op, { Name: … })` see another. The rule NEVER autofixes (decision #63 / PT-14, kept by the user on 2026-11-30 despite H7 plan row 9): renaming the `name` can break `recover(op, { OldName })` or `e.name === 'OldName'` elsewhere, so the rename is an editor suggestion (`@fix:suggest`) the human applies knowingly. The suggestion keeps the quote style and the type argument list. `extendsError` stays a suggestion too: swapping the base class needs a human to declare the fields.

Message ids and texts (catalogue, "what is wrong. Fix: how"):
- `tagMismatch`: "The class name and the string given to `NamedError` differ, so logs and `name` disagree. Fix: make the two equal." Reported on the string. Suggestion `renameTag`: the string becomes the class name. No autofix.
- `renameTag`: "The string given to `NamedError` differs from the class name. Fix: Replace the string with the class name." Offered as the one suggestion of `tagMismatch`.
- `extendsError`: "A failure class extends an error class directly. Fix: Use `NamedError(name)` as the base class instead of the error class." Reported on the base expression. Suggestion `extendTagged`: "The class does not extend `NamedError`. Fix: Use `NamedError('<ClassName>')<{}>` as the base class." Only for named classes.
- `notTagged`: "This class still extends an Effect tagged error. Fix: Rewrite it to `NamedError(name)`." (the task text calls this "incompleteMigration"; the catalogue id `notTagged` wins so the catalogue test stays green). No suggestion: `migrate-tagged-error` owns that rewrite; the message points to it.

Rule contract:
- Looks only at `class X extends <expr>` (declarations and class expressions). `<expr>` is judged when it is: a call of the core `NamedError` (a named import, also renamed, or `ns.NamedError` of a namespace import, from `@better-effect/core` or `@better-effect/kit/core`) in either heritage form `NamedError('T')<F>` or `NamedError('T')<F>()`, an identifier or member ending in `Error` (`Error`, `TypeError`, `RangeError`, `AggregateError`, `MyError`), or `Data.TaggedError(...)` / `Schema.TaggedError(...)` calls. Any other base (domain classes, mixins, `Timeout`) is not judged.
- Option `allowedBases` (string array, default exported constant `DEFAULT_ALLOWED_BASES = ['Timeout', 'OpFailure']`): identifiers exempt from `extendsError`. Passing the option REPLACES the default list.
- The string is a string literal or a template literal without substitutions. Any other first argument (identifier, template with substitutions, spread `...args`, no argument) cannot be compared: no report, no crash.
- Only the heritage call is compared. Members of the class body (a `name` or legacy `_tag` property, computed keys such as `['name']`) are not judged here and are never changed by the suggestion (`no-underscore-tag` owns `_tag`).
- Syntax only. `@typed` does not apply; with or without `parserServices.program` the output is identical, nothing crashes.
- Hosts: identical reports and suggestion outputs in oxlint (jsPlugins), ESLint 10 and rslint. Report positions are 1-based line:column of the node named in each scenario.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output).

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-name-class-mismatch` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And `NamedError` is imported from `@better-effect/core` in every source below
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:none @QG-10 @QG-02
Scenario: valid, the tag equals the class name
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:suggest @DL-58 @T-1125
Scenario: the tag differs from the class name, report and suggestion
  Given the source below
  When the rule runs
  Then it reports `tagMismatch` at 2:35 (the string given to `NamedError`)
  And it offers the suggestion `renameTag` and no autofix
  And applying the suggestion gives the second block
  And the quote style of the literal and the type argument list are unchanged
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('Missing')<{ id: string }> {}
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:suggest @T-1125
Scenario: a double-quoted tag keeps its quote style in the suggestion
  Given the source below
  When the rule runs
  Then it reports `tagMismatch` at 2:35
  And applying the suggestion `renameTag` gives the second block
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError("Missing") {}
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError("NotFound") {}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:suggest
Scenario: a class that extends Error directly gets the suggestion NamedError
  Given the source below
  When the rule runs
  Then it reports `extendsError` at 2:20 (the base `Error`)
  And applying suggestion `extendTagged` gives the second block
  And no autofix is offered
```
```ts
import { NamedError } from '@better-effect/core';
class Boom extends Error {}
```
```ts
import { NamedError } from '@better-effect/core';
class Boom extends NamedError('Boom')<{}> {}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:suggest
Scenario: a class with a body that extends Error keeps its members in the suggestion
  Given the source below
  When the rule runs
  Then it reports `extendsError` at 2:20
  And applying suggestion `extendTagged` gives the second block
  And every member and the spacing of the body are unchanged
```
```ts
import { NamedError } from '@better-effect/core';
class Boom extends Error {
  code = 7;
}
```
```ts
import { NamedError } from '@better-effect/core';
class Boom extends NamedError('Boom')<{}> {
  code = 7;
}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:suggest
Scenario: other native error bases are judged the same way
  Given the source below
  When the rule runs
  Then it reports `extendsError` at 2:24 for `TypeError` and at 3:23 for `AppError`
  And each has suggestion `extendTagged` using its own class name as the tag
```
```ts
import { NamedError } from '@better-effect/core';
class BadInput extends TypeError {}
class Wrapped extends AppError {}
declare class AppError {}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:none
Scenario: valid, an allowed base is exempt by default
  Given the source below and the default `allowedBases`
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from '@better-effect/core';
declare class Timeout {}
class Slow extends Timeout {}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:suggest
Scenario: the option allowedBases replaces the default list
  Given the rule option `{ allowedBases: ['AppError'] }`
  And the source below
  When the rule runs
  Then it reports nothing for `A` (allowed by the option)
  And it reports `extendsError` at 4:17 for `Timeout2Error` (the default list no longer applies, and the name ends in Error)
```
```ts
import { NamedError } from '@better-effect/core';
declare class AppError {}
class A extends AppError {}
class B extends Timeout2Error {}
declare class Timeout2Error {}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:none @MG-01
Scenario: a leftover Effect tagged base is reported as incomplete migration, without suggestion
  Given the source below
  When the rule runs
  Then it reports `notTagged` at 2:17 (the base call `Data.TaggedError('X')`)
  And no suggestion is offered because `migrate-tagged-error` owns that rewrite
```
```ts
import { Data } from 'effect';
class X extends Data.TaggedError('X')<{ a: number }> {}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:none
Scenario: a leftover Schema.TaggedError base is reported the same way
  Given the source below
  When the rule runs
  Then it reports `notTagged` at 2:17
  And no suggestion is offered
```
```ts
import { Schema } from 'effect';
class Y extends Schema.TaggedError<Y>()('Y', {}) {}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:none
Scenario: valid, an unrelated domain base class is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from '@better-effect/core';
declare class BaseRepo {}
class Repo extends BaseRepo {}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:none
Scenario: an anonymous class expression extending Error is reported without suggestion
  Given the source below
  When the rule runs
  Then it reports `extendsError` at 2:25
  And no suggestion is offered because there is no class name to use as the tag
```
```ts
import { NamedError } from '@better-effect/core';
const C = class extends Error {};
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:suggest
Scenario: a named class expression uses its own name as the tag
  Given the source below
  When the rule runs
  Then it reports `extendsError` at 2:31
  And applying suggestion `extendTagged` gives the second block
```
```ts
import { NamedError } from '@better-effect/core';
const C = class Named extends Error {};
```
```ts
import { NamedError } from '@better-effect/core';
const C = class Named extends NamedError('Named')<{}> {};
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:none
Scenario: valid, a non-literal tag cannot be compared
  Given the source below
  When the rule runs
  Then it reports nothing and does not crash
```
```ts
import { NamedError } from '@better-effect/core';
const tag = 'Other' as const;
class X extends NamedError(tag) {}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:none
Scenario: valid, a NamedError call from another library is still compared only when named NamedError from core
  Given the source below, where `NamedError` is imported from `some-other-lib`
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from 'some-other-lib';
class Foo extends NamedError('Bar') {}
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:suggest @typed
Scenario: same output with and without type information
  Given the source of the scenario "the tag differs from the class name"
  When the rule runs in ESLint with `parserServices.program`, in rslint, and in oxlint without it
  Then every host reports `tagMismatch` at 2:35 with the same message text
  And every host offers the same suggestion output
  And no host crashes when `parserServices.program` is missing
```

```gherkin
@rule:no-name-class-mismatch @phase3 @catalogue:9 @fix:suggest
Scenario: idempotent second pass
  Given the output of applying `extendTagged` to `class Boom extends Error {}`
  And the output of the `renameTag` suggestion of the mismatching class
  When the rule runs again on each output
  Then it reports nothing and offers nothing
```

## H7 `name` discriminant scenarios (T-1125)

```gherkin
@rule:no-name-class-mismatch @catalogue:9 @fix:none @DL-58 @T-1125
Scenario: valid, an H7 failure class whose name is read with e.name
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
const isNotFound = (e: Error): boolean => e.name === 'NotFound';
```

```gherkin
@rule:no-name-class-mismatch @catalogue:9 @fix:suggest @DL-58 @T-1125
Scenario: a legacy fixture that still declares `_tag` is still reported
  Given the source below, where the class body still declares a `_tag` property
  When the rule runs
  Then it reports `tagMismatch` at 2:35
  And applying the suggestion `renameTag` gives the second block
  And the `_tag` member is unchanged
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('Missing')<{ id: string }> {
  readonly _tag = 'Missing';
}
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {
  readonly _tag = 'Missing';
}
```

```gherkin
@rule:no-name-class-mismatch @catalogue:9 @fix:suggest @T-1125
Scenario: a renamed import of NamedError is compared too
  Given the source below
  When the rule runs
  Then it reports `tagMismatch` at 2:26
  And applying the suggestion `renameTag` gives the second block
```
```ts
import { NamedError as T } from '@better-effect/core';
class NotFound extends T('Missing') {}
```
```ts
import { NamedError as T } from '@better-effect/core';
class NotFound extends T('NotFound') {}
```

```gherkin
@rule:no-name-class-mismatch @catalogue:9 @fix:suggest @T-1125
Scenario: a namespace import of core is compared too
  Given the source below
  When the rule runs
  Then it reports `tagMismatch` at 2:40
  And applying the suggestion `renameTag` gives the second block
```
```ts
import * as core from '@better-effect/core';
class NotFound extends core.NamedError('Missing')<{}> {}
```
```ts
import * as core from '@better-effect/core';
class NotFound extends core.NamedError('NotFound')<{}> {}
```

```gherkin
@rule:no-name-class-mismatch @catalogue:9 @fix:suggest @T-1125
Scenario: NamedError imported from the kit entry of core is compared too
  Given the source below
  When the rule runs
  Then it reports `tagMismatch` at 2:35
  And applying the suggestion `renameTag` gives the second block
```
```ts
import { NamedError } from '@better-effect/kit/core';
class NotFound extends NamedError('Missing') {}
```
```ts
import { NamedError } from '@better-effect/kit/core';
class NotFound extends NamedError('NotFound') {}
```

```gherkin
@rule:no-name-class-mismatch @catalogue:9 @fix:suggest @T-1125
Scenario: the called heritage form NamedError('T')<F>() is compared too
  Given the source below
  When the rule runs
  Then it reports `tagMismatch` at 2:35
  And applying the suggestion `renameTag` gives the second block
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('Missing')<{ id: string }>() {}
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }>() {}
```

```gherkin
@rule:no-name-class-mismatch @catalogue:9 @fix:suggest @T-1125
Scenario: a template literal without substitutions is compared and keeps its backticks
  Given the source below
  When the rule runs
  Then it reports `tagMismatch` at 2:35
  And applying the suggestion `renameTag` gives the second block
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError(`Missing`) {}
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError(`NotFound`) {}
```

```gherkin
@rule:no-name-class-mismatch @catalogue:9 @fix:none @T-1125
Scenario: exceptional, a spread argument cannot be compared
  Given the source below
  When the rule runs
  Then it reports nothing and does not crash
```
```ts
import { NamedError } from '@better-effect/core';
const args = ['Missing'] as const;
class NotFound extends NamedError(...args) {}
```

```gherkin
@rule:no-name-class-mismatch @catalogue:9 @fix:none @T-1125
Scenario: exceptional, a template literal with a substitution cannot be compared
  Given the source below
  When the rule runs
  Then it reports nothing and does not crash
```
```ts
import { NamedError } from '@better-effect/core';
const base = 'Not';
class NotFound extends NamedError(`${base}Found`) {}
```

```gherkin
@rule:no-name-class-mismatch @catalogue:9 @fix:none @T-1125
Scenario: exceptional, NamedError called without an argument is not judged
  Given the source below
  When the rule runs
  Then it reports nothing and does not crash
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError() {}
```

```gherkin
@rule:no-name-class-mismatch @catalogue:9 @fix:none @T-1125
Scenario: exceptional, a computed `name` key in the class body is not judged
  Given the source below, where the heritage string equals the class name
  When the rule runs
  Then it reports nothing and does not crash
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{}> {
  ['name'] = 'Other';
}
```
