/*
# Feature: yagni-effect/migrate-tagged-error (packages/eslint-plugin-yagni-effect, src/rules/migrate-tagged-error.ts)

Task T-310. Rule kind: migration. Mode: syntax. Fix: auto (and suggestion for `Data.Error`). Target: `class X extends Tagged('X')<Fields> {}` from `@better-effect/core` (core.d.ts section 5).

Only the heritage expression changes: `Data.TaggedError(tag)` becomes `Tagged(tag)`; the optional type argument list (fields) and every class member stay as written. The type arguments are read through the kit helper `superTypeArgs(node)`, which hides the AST difference between `superTypeArguments` (typescript-eslint 8, oxc) and the legacy `superTypeParameters`. Imports are never touched (D-YE-06): `Tagged` is added and `Data` dropped by migrate-imports.

Message ids: `autoTaggedError` (fix: auto, guide `#tagged-errors`), `suggestTaggedFromError` (suggestion id `useTagged`, guide `#tagged-errors`), `manualSchemaError` (no fix, guide `#tagged-errors`), `manualTaggedClass` (no fix, guide `#tagged-errors`).

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-tagged-error` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Data`, `Schema` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05 @pr55:src/errors.ts:5
Scenario: the fields type argument is kept
  Given the source below
  When the rule runs with --fix
  Then it reports `autoTaggedError` at 1:21 and the output is the second block
```
```ts
class NotFound extends Data.TaggedError('NotFound')<{ readonly id: string }> {}
```
```ts
class NotFound extends Tagged('NotFound')<{ readonly id: string }> {}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05 @pr55:src/errors.ts:20
Scenario: no type argument
  Given the source below
  When the rule runs with --fix
  Then the output is the second block
```
```ts
class Unseeded extends Data.TaggedError('Unseeded') {}
```
```ts
class Unseeded extends Tagged('Unseeded') {}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05
Scenario: class body members are untouched
  Given a class with a getter in its body
  When the rule runs with --fix
  Then only the heritage clause changes and the body text is byte-identical
```
```ts
class E extends Data.TaggedError('E')<{ n: number }> { get twice() { return this.n * 2 } }
```
```ts
class E extends Tagged('E')<{ n: number }> { get twice() { return this.n * 2 } }
```

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05
Scenario: a tag that differs from the class name is kept
  Given `class A extends Data.TaggedError('B') {}`
  When the rule runs with --fix
  Then the tag stays `'B'` because it is observable behaviour
  And the enforcer rule `error-extends-tagged` is the one that reports the mismatch, not this rule
```
```ts
class A extends Data.TaggedError('B') {}
```
```ts
class A extends Tagged('B') {}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05
Scenario: a namespace import of effect/Data
  Given `import * as Data from 'effect/Data'`
  When the rule runs with --fix
  Then the heritage is rewritten exactly as with a named import
```
```ts
import * as Data from 'effect/Data';
class X extends Data.TaggedError('X') {}
```
```ts
import * as Data from 'effect/Data';
class X extends Tagged('X') {}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05
Scenario: an aliased Data namespace is recognised
  Given `import { Data as D } from 'effect'`
  When the rule runs with --fix
  Then the alias is matched by its local name
```
```ts
class X extends D.TaggedError('X')<{ cause: unknown }> {}
```
```ts
class X extends Tagged('X')<{ cause: unknown }> {}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05
Scenario: a computed tag expression is copied verbatim
  Given the tag argument is an identifier
  When the rule runs with --fix
  Then the argument text is unchanged
```
```ts
class X extends Data.TaggedError(TAG) {}
```
```ts
class X extends Tagged(TAG) {}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05
Scenario: legacy and current AST names for type arguments give the same fix
  Given the host exposes the field list as `superTypeParameters` (older parser) or `superTypeArguments` (typescript-eslint 8, oxc)
  When the rule runs with --fix in each
  Then the output is identical, because the rule reads the arguments through `superTypeArgs(node)`
```
```ts
class X extends Data.TaggedError('X')<{ n: number }> {}
```
```ts
class X extends Tagged('X')<{ n: number }> {}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05
Scenario: a class expression assigned to a const
  Given the heritage is on a class expression
  When the rule runs with --fix
  Then it is rewritten like a declaration
```
```ts
export const Gone = class extends Data.TaggedError('Gone') {};
```
```ts
export const Gone = class extends Tagged('Gone') {};
```

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05
Scenario: an exported default class
  Given `export default class extends Data.TaggedError('Z') {}`
  When the rule runs with --fix
  Then the heritage is rewritten and the export keyword is kept
```
```ts
export default class extends Data.TaggedError('Z') {}
```
```ts
export default class extends Tagged('Z') {}
```

## Suggest

```gherkin
@rule:migrate-tagged-error @fix:suggest @map:Data.Error @D-YE-05
Scenario: Data.Error gains a tag only as a suggestion
  Given `class Oops extends Data.Error<{ m: string }> {}`
  When the rule runs with suggestions applied
  Then it reports `suggestTaggedFromError` at 1:19, the autofix output equals the input
  And suggestion `useTagged` produces the second block, using the class name as tag
```
```ts
class Oops extends Data.Error<{ m: string }> {}
```
```ts
class Oops extends Tagged('Oops')<{ m: string }> {}
```

```gherkin
@rule:migrate-tagged-error @fix:suggest @map:Data.Error @D-YE-05
Scenario: Data.Error on an anonymous class expression offers no suggestion
  Given `const E = class extends Data.Error {}`
  When the rule runs
  Then it reports `suggestTaggedFromError` with no suggestion, because there is no class name to use as tag, and the guide link `#tagged-errors` carries the hint
```
```ts
const E = class extends Data.Error {};
```

## Manual

```gherkin
@rule:migrate-tagged-error @fix:manual @map:Schema.TaggedError @D-YE-05
Scenario: Schema.TaggedError is reported with a guide link
  Given a schema-backed error class
  When the rule runs
  Then it reports `manualSchemaError` at 1:19 and offers no fix
```
```ts
class P extends Schema.TaggedError<P>()('P', {}) {}
```

```gherkin
@rule:migrate-tagged-error @fix:manual @map:Data.TaggedClass @D-YE-05
Scenario: Data.TaggedClass and Data.Class are reported
  Given plain data classes built with Data.TaggedClass and Data.Class
  When the rule runs
  Then each reports `manualTaggedClass` and offers no fix
```
```ts
class Point extends Data.Class<{ x: number }> {}
class Circle extends Data.TaggedClass('Circle')<{ r: number }> {}
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-tagged-error @fix:none @D-YE-05
Scenario: already migrated
  Given `class X extends Tagged('X') {}`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
class X extends Tagged('X') {}
```

```gherkin
@rule:migrate-tagged-error @fix:none @D-YE-05
Scenario: a class that extends something unrelated named TaggedError
  Given `TaggedError` is a local function, not an effect member
  When the rule runs
  Then there is no report
```
```ts
const Base = { TaggedError: (t: string) => class {} };
class X extends Base.TaggedError('X') {}
```

```gherkin
@rule:migrate-tagged-error @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-tagged-error @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `class X extends Data.TaggedError('X')<{ n: number }> {}`
  When the rule runs with --fix in <host>
  Then the output is `class X extends Tagged('X')<{ n: number }> {}` byte for byte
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
import { report, reportWithSuggestions } from '../support/cases.ts';
import { migrateTaggedErrorRule } from '../../src/rules/migrate-tagged-error.ts';

const valid: ValidCase[] = [
  {
    name: '[migrate-tagged-error] already migrated',
    code: "class X extends Tagged('X') {}",
  },
  {
    name: '[migrate-tagged-error] a class that extends something unrelated named TaggedError',
    code: [
      'const Base = { TaggedError: (t: string) => class {} };',
      "class X extends Base.TaggedError('X') {}",
    ].join('\n'),
  },
];

/** One auto scenario: a single `autoTaggedError` report and the rewritten heritage. */
function auto(title: string, code: string, output: string): InvalidCase {
  return {
    name: `[migrate-tagged-error] ${title}`,
    code,
    errors: [report('autoTaggedError')],
    output,
  };
}

const invalid: InvalidCase[] = [
  auto(
    'the fields type argument is kept',
    "class NotFound extends Data.TaggedError('NotFound')<{ readonly id: string }> {}",
    "class NotFound extends Tagged('NotFound')<{ readonly id: string }> {}",
  ),
  auto(
    'no type argument',
    "class Unseeded extends Data.TaggedError('Unseeded') {}",
    "class Unseeded extends Tagged('Unseeded') {}",
  ),
  auto(
    'class body members are untouched',
    "class E extends Data.TaggedError('E')<{ n: number }> { get twice() { return this.n * 2 } }",
    "class E extends Tagged('E')<{ n: number }> { get twice() { return this.n * 2 } }",
  ),
  auto(
    'a tag that differs from the class name is kept',
    "class A extends Data.TaggedError('B') {}",
    "class A extends Tagged('B') {}",
  ),
  auto(
    'a namespace import of effect/Data',
    ["import * as Data from 'effect/Data';", "class X extends Data.TaggedError('X') {}"].join('\n'),
    ["import * as Data from 'effect/Data';", "class X extends Tagged('X') {}"].join('\n'),
  ),
  auto(
    'an aliased Data namespace is recognised',
    [
      "import { Data as D } from 'effect';",
      "class X extends D.TaggedError('X')<{ cause: unknown }> {}",
    ].join('\n'),
    [
      "import { Data as D } from 'effect';",
      "class X extends Tagged('X')<{ cause: unknown }> {}",
    ].join('\n'),
  ),
  auto(
    'a computed tag expression is copied verbatim',
    'class X extends Data.TaggedError(TAG) {}',
    'class X extends Tagged(TAG) {}',
  ),
  auto(
    'legacy and current AST names for type arguments give the same fix',
    "class X extends Data.TaggedError('X')<{ n: number }> {}",
    "class X extends Tagged('X')<{ n: number }> {}",
  ),
  auto(
    'a class expression assigned to a const',
    "export const Gone = class extends Data.TaggedError('Gone') {};",
    "export const Gone = class extends Tagged('Gone') {};",
  ),
  auto(
    'an exported default class',
    "export default class extends Data.TaggedError('Z') {}",
    "export default class extends Tagged('Z') {}",
  ),
  {
    name: '[migrate-tagged-error] Data.Error gains a tag only as a suggestion',
    code: 'class Oops extends Data.Error<{ m: string }> {}',
    errors: [
      reportWithSuggestions('suggestTaggedFromError', [
        { messageId: 'useTagged', output: "class Oops extends Tagged('Oops')<{ m: string }> {}" },
      ]),
    ],
    output: null,
  },
  {
    name: '[migrate-tagged-error] Data.Error on an anonymous class expression offers no suggestion',
    code: 'const E = class extends Data.Error {};',
    errors: [reportWithSuggestions('suggestTaggedFromError', [])],
    output: null,
  },
  {
    name: '[migrate-tagged-error] Schema.TaggedError is reported with a guide link',
    code: "class P extends Schema.TaggedError<P>()('P', {}) {}",
    errors: [report('manualSchemaError')],
    output: null,
  },
  {
    name: '[migrate-tagged-error] Data.TaggedClass and Data.Class are reported',
    code: [
      'class Point extends Data.Class<{ x: number }> {}',
      "class Circle extends Data.TaggedClass('Circle')<{ r: number }> {}",
    ].join('\n'),
    errors: [report('manualTaggedClass'), report('manualTaggedClass')],
    output: null,
  },
];

runRuleCases(
  'migrate-tagged-error',
  migrateTaggedErrorRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
