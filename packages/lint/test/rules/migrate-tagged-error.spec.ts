/*
# Feature: yagni-effect/migrate-tagged-error (packages/lint, src/rules/migrate-tagged-error.ts)

Task T-775 (phase 3 re-plan; supersedes T-310/T-311/T-312). Rule kind: migration. Mode: syntax. Fix: automatic everywhere; where the shape cannot be converted the rule leaves valid code and reports a fallback line (no suggestion, no manual item, DL-24). Rule name in configs: `@better-effect/migrate-tagged-error`.

Target (`ai-plans/bdd/core/named-error.feature.md`, core `NamedError`): `class X extends NamedError('X')<Fields> {}` from `@better-effect/core`. The failure discriminant is the string field `name` (T-1101, DL-58); the class form `NamedError('X')` sets it, so a class conversion needs no field of its own. Data classes keep their own discriminant `kind`. Imports are never touched (D-YE-06): `NamedError` is added and `Data` dropped by migrate-imports.

Rewrites:
- `Data.TaggedError(tag)` becomes `NamedError(tag)`; the optional type argument list (fields) and every class member stay as written. The type arguments are read through the kit helper `superTypeArgs(node)`, which hides the AST difference between `superTypeArguments` (typescript-eslint 8, oxc) and the legacy `superTypeParameters`.
- `Data.Error<F>` gets the CLASS NAME as tag: `class Oops extends Data.Error<F> {}` becomes `class Oops extends NamedError('Oops')<F> {}` (the tag equals the class name, so the enforcer `no-name-class-mismatch` stays quiet). A class expression assigned to a const uses the const name; a class expression with no name at all (an argument, a default export) has no tag to take and reports `fallbackAnonymous` (MG-01, MG-14).
- `Data.TaggedClass('T')<F>` becomes a plain class that gets `readonly kind = 'T';` (data unions discriminate by `kind`, H7; the literal type is inferred from the readonly initializer, no `as const`; readers of `_tag` on the class are not rewritten), declares each field of the type literal `F` as a readonly property and assigns them in a constructor that takes one `fields` argument (erasable syntax, no parameter properties, MG-14). Existing class members are kept after the constructor. A type argument that is not an object type literal (a named type, an intersection) or a literal with method members has no field list to copy: `fallbackDataFields`.
- `Data.Class<F>` becomes the same plain class without `kind`. The old class compared by structure; the plain class compares by reference. The fix is applied and the report carries the note `noteEquality` (confidence medium).
- Reads of the old discriminant (T-1172): a comparison `e._tag === 'X'` (also `!==`, `==`, `!=`, and the optional and bracket forms) or `switch (e._tag)` becomes `e.name === 'X'` / `switch (e.name)`, but only when the file proves `e` is a failure: (a) a parameter annotated with a failure class declared in the same file (`Data.TaggedError`, `Data.Error` or `NamedError` heritage), (b) a variable inside the branch of `e instanceof C` for such a class `C` (if, conditional, right side of `&&`), (c) `this` in an instance member of such a class, (d) the first parameter of a handler passed to core `recover`, (e) `<value>.error` in a branch where `<value>.kind === 'failure'` (the provenance helpers of T-1133, kit `failure-provenance`). Every other read (unknown value, a data class, a plain object, a read that is not compared) is left alone: no type information, no guess. Only the key changes, the rest of the expression is byte-identical. The report is `autoErrorTagRead`, the site key is the one of `Data.TaggedError`.
- Serialisation (T-1172, D-H7-13): `JSON.stringify(x)` where `x` is proven a failure by the same shapes is reported with the note `noteErrorWire`, nothing is rewritten (a wire format that must keep `_tag` is written by hand; the generated encoders do not exist yet).
- `Schema.TaggedError` stays reported with the guide link (MG-09, backlog): `fallbackSchemaError`, code unchanged.

Message ids and texts (what is wrong, then Fix):
- `autoTaggedError`: "This failure class extends Effect's tagged error. Fix: `class X extends NamedError('X')<Fields> {}` from `@better-effect/core`."
- `autoDataError`: "This class extends Effect's untagged error. Fix: `class X extends NamedError('X')<Fields> {}` with the class name as tag."
- `autoTaggedClass`: "A tagged data class has no counterpart. Fix: a plain class with `readonly kind = 'T'` and readonly fields set in the constructor."
- `autoDataClass`: "A data class has no counterpart. Fix: a plain class with readonly fields set in the constructor."
- `noteEquality`: "The old class compared by structure, the plain class compares by reference. Fix: compare the fields yourself where equality matters."
- `fallbackAnonymous`: "An anonymous class has no name to use as the tag. Fix: name the class, then `NamedError('Name')`."
- `fallbackDataFields`: "The fields of this data class are not an object type literal. Fix: write the fields as readonly properties and a constructor by hand."
- `autoErrorTagRead`: "A failure is told apart by `name`, not by the old `_tag` field. Fix: compare `e.name === 'Name'` or `switch (e.name)`."
- `noteErrorWire`: "This failure is serialised as a whole, and the new failure has `name` where the old one had `_tag`. Fix: check the wire format and write the encoder for the fields it needs by hand."
- `fallbackSchemaError`: "A schema-backed error has no automatic rewrite. Fix: a `NamedError` class plus a plain decoder, see the guide."

Guide anchor `#tagged-errors`. How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-tagged-error` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Data`, `Schema` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05 @MG-01 @pr55:src/errors.ts:5
Scenario: the fields type argument is kept
  Given the source below
  When the rule runs with --fix
  Then it reports `autoTaggedError` at 1:21 and the output is the second block
```
```ts
class NotFound extends Data.TaggedError('NotFound')<{ readonly id: string }> {}
```
```ts
class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}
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
class Unseeded extends NamedError('Unseeded') {}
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
class E extends NamedError('E')<{ n: number }> { get twice() { return this.n * 2 } }
```

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05
Scenario: a tag that differs from the class name is kept
  Given `class A extends Data.TaggedError('B') {}`
  When the rule runs with --fix
  Then the tag stays `'B'` because it is observable behaviour
  And the enforcer rule `no-name-class-mismatch` (renamed from `error-extends-tagged`) is the one that reports the mismatch, not this rule
```
```ts
class A extends Data.TaggedError('B') {}
```
```ts
class A extends NamedError('B') {}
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
class X extends NamedError('X') {}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @map:Data.TaggedError @D-YE-05
Scenario: an aliased Data namespace is recognised
  Given `import { Data as D } from 'effect'`
  When the rule runs with --fix
  Then the alias is matched by its local name
```
```ts
import { Data as D } from 'effect';
class X extends D.TaggedError('X')<{ cause: unknown }> {}
```
```ts
import { Data as D } from 'effect';
class X extends NamedError('X')<{ cause: unknown }> {}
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
class X extends NamedError(TAG) {}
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
class X extends NamedError('X')<{ n: number }> {}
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
export const Gone = class extends NamedError('Gone') {};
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
export default class extends NamedError('Z') {}
```

## Auto (phase 3: was suggest or manual)

```gherkin
@rule:migrate-tagged-error @fix:auto @phase3 @MG-01 @MG-14 @map:Data.Error @D-YE-05
Scenario: Data.Error gains the class name as tag
  Given `class Oops extends Data.Error<{ m: string }> {}`
  When the rule runs with --fix
  Then it reports `autoDataError` and the output is the second block, with the class name as tag
```
```ts
class Oops extends Data.Error<{ m: string }> {}
```
```ts
class Oops extends NamedError('Oops')<{ m: string }> {}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @phase3 @MG-01 @map:Data.Error @D-YE-05
Scenario: Data.Error without a type argument
  Given `class Plain extends Data.Error {}`
  When the rule runs with --fix
  Then the output is `class Plain extends NamedError('Plain') {}`
```
```ts
class Plain extends Data.Error {}
```
```ts
class Plain extends NamedError('Plain') {}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @phase3 @MG-01 @map:Data.Error @D-YE-05
Scenario: Data.Error on a class expression assigned to a const uses the const name
  Given `const E = class extends Data.Error {}` and an exported const
  When the rule runs with --fix
  Then the tag is the name of the const
```
```ts
const E = class extends Data.Error {};
export const Gone = class extends Data.Error<{ id: string }> {};
```
```ts
const E = class extends NamedError('E') {};
export const Gone = class extends NamedError('Gone')<{ id: string }> {};
```

```gherkin
@rule:migrate-tagged-error @fix:auto @phase3 @MG-14 @map:Data.TaggedClass @D-YE-05
Scenario: Data.TaggedClass becomes a plain class with kind and fields
  Given a tagged data class with two fields
  When the rule runs with --fix
  Then it reports `autoTaggedClass` and the output is the second block
  And `kind` holds the written tag, each field is a readonly property and the constructor takes one `fields` argument
```
```ts
class Circle extends Data.TaggedClass('Circle')<{ r: number; label?: string }> {}
```
```ts
class Circle {
  readonly kind = 'Circle';
  readonly r: number;
  readonly label?: string;
  constructor(fields: { r: number; label?: string }) {
    this.r = fields.r;
    this.label = fields.label;
  }
}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @phase3 @MG-14 @map:Data.TaggedClass @D-YE-05
Scenario: Data.TaggedClass without fields and with body members
  Given one class without a type argument and one with a getter in its body
  When the rule runs with --fix
  Then the first has only `kind`, and the second keeps its getter after the constructor
```
```ts
class Bare extends Data.TaggedClass('Bare') {}
class Box extends Data.TaggedClass('Box')<{ n: number }> { get twice() { return this.n * 2; } }
```
```ts
class Bare {
  readonly kind = 'Bare';
}
class Box {
  readonly kind = 'Box';
  readonly n: number;
  constructor(fields: { n: number }) {
    this.n = fields.n;
  }
  get twice() { return this.n * 2; }
}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @phase3 @MG-14 @map:Data.Class @D-YE-05
Scenario: Data.Class becomes a plain class and notes the lost structural equality
  Given a data class with one field
  When the rule runs with --fix
  Then it reports `autoDataClass` and `noteEquality`, and the output is the second block without `kind`
```
```ts
class Point extends Data.Class<{ x: number }> {}
```
```ts
class Point {
  readonly x: number;
  constructor(fields: { x: number }) {
    this.x = fields.x;
  }
}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @phase3 @MG-14 @map:Data.TaggedClass @D-YE-05
Scenario: an exported class keeps its export keyword
  Given `export class Tick extends Data.TaggedClass('Tick')<{ at: number }> {}`
  When the rule runs with --fix
  Then the plain class is exported and the constructor uses the written field list
```
```ts
export class Tick extends Data.TaggedClass('Tick')<{ at: number }> {}
```
```ts
export class Tick {
  readonly kind = 'Tick';
  readonly at: number;
  constructor(fields: { at: number }) {
    this.at = fields.at;
  }
}
```

## Fallback reports (code stays valid)

```gherkin
@rule:migrate-tagged-error @fix:none @phase3 @MG-01 @map:Data.Error @D-YE-05
Scenario: Data.Error on a truly anonymous class expression
  Given a class expression passed as an argument, with no class name and no const to name it
  When the rule runs with --fix
  Then it reports `fallbackAnonymous` with link `#tagged-errors` and the text does not change
```
```ts
register(class extends Data.Error {});
```

```gherkin
@rule:migrate-tagged-error @fix:none @phase3 @MG-14 @map:Data.TaggedClass @D-YE-05
Scenario: data class fields that are not an object type literal
  Given the fields are a named type and an intersection
  When the rule runs with --fix
  Then each reports `fallbackDataFields` and the text does not change
```
```ts
class A extends Data.TaggedClass('A')<Fields> {}
class B extends Data.Class<One & Two> {}
```

```gherkin
@rule:migrate-tagged-error @fix:none @phase3 @MG-09 @map:Schema.TaggedError @D-YE-05
Scenario: Schema.TaggedError is reported with a guide link
  Given a schema-backed error class
  When the rule runs
  Then it reports `fallbackSchemaError` with link `#tagged-errors` and the text does not change
```
```ts
class P extends Schema.TaggedError<P>()('P', {}) {}
```

## Auto (T-1172: reads of the failure tag become `name`)

```gherkin
@rule:migrate-tagged-error @fix:auto @T-1172 @DL-58 @SP-16
Scenario: a comparison on a parameter typed with a same-file failure class
  Given a failure class and a function whose parameter is annotated with it
  When the rule runs with --fix
  Then it reports `autoTaggedError` and `autoErrorTagRead` and the output is the second block
  And only the class heritage and the key `_tag` change
```
```ts
class NotFound extends Data.TaggedError('NotFound')<{ id: string }> {}
function isMissing(e: NotFound): boolean {
  return e._tag === 'NotFound';
}
```
```ts
class NotFound extends NamedError('NotFound')<{ id: string }> {}
function isMissing(e: NotFound): boolean {
  return e.name === 'NotFound';
}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @T-1172 @DL-58
Scenario: a switch on the tag of an instanceof-narrowed value, in the branch only
  Given a failure class and a function that narrows with instanceof
  When the rule runs with --fix
  Then the read in the narrowed branch is rewritten
  And the same read outside the branch is untouched (the value may be anything there)
```
```ts
class Gone extends NamedError('Gone') {}
export function code(e: unknown): number {
  if (e instanceof Gone) {
    switch (e._tag) {
      case 'Gone':
        return 1;
    }
  }
  return e._tag === 'Gone' ? 2 : 0;
}
```
```ts
class Gone extends NamedError('Gone') {}
export function code(e: unknown): number {
  if (e instanceof Gone) {
    switch (e.name) {
      case 'Gone':
        return 1;
    }
  }
  return e._tag === 'Gone' ? 2 : 0;
}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @T-1172 @DL-58
Scenario: an instanceof guard joined with && and a conditional expression
  Given a failure class and two guarded reads
  When the rule runs with --fix
  Then both reads are rewritten
```
```ts
class Gone extends NamedError('Gone') {}
export const a = (e: unknown) => e instanceof Gone && e._tag === 'Gone';
export const b = (e: unknown) => (e instanceof Gone ? e._tag !== 'Gone' : false);
```
```ts
class Gone extends NamedError('Gone') {}
export const a = (e: unknown) => e instanceof Gone && e.name === 'Gone';
export const b = (e: unknown) => (e instanceof Gone ? e.name !== 'Gone' : false);
```

```gherkin
@rule:migrate-tagged-error @fix:auto @T-1172 @DL-58
Scenario: `this` in an instance member of a failure class
  Given a failure class with a getter that compares `this._tag`
  When the rule runs with --fix
  Then the key becomes `name`
```
```ts
class Gone extends Data.Error {
  get isGone() {
    return this._tag === 'Gone';
  }
}
```
```ts
class Gone extends NamedError('Gone') {
  get isGone() {
    return this.name === 'Gone';
  }
}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @T-1172 @DL-58 @SP-16
Scenario: the optional and bracket forms keep their shape
  Given a parameter typed with a failure class, read as `e?._tag` and `e['_tag']`
  When the rule runs with --fix
  Then they become `e?.name` and `e.name`
```
```ts
class Gone extends NamedError('Gone') {}
export const a = (e: Gone) => e?._tag === 'Gone';
export const b = (e: Gone) => e['_tag'] === 'Gone';
```
```ts
class Gone extends NamedError('Gone') {}
export const a = (e: Gone) => e?.name === 'Gone';
export const b = (e: Gone) => e.name === 'Gone';
```

```gherkin
@rule:migrate-tagged-error @fix:auto @T-1172 @DL-58
Scenario: a handler of core recover and a failed outcome
  Given a `recover` handler and a `kind === 'failure'` branch
  When the rule runs with --fix
  Then both comparisons are rewritten by this rule too
```
```ts
import { recover } from '@better-effect/core';
export const safe = recover(load, {
  NotFound: (e) => (e._tag === 'NotFound' ? 'missing' : 'other'),
});
export function code(r: Outcome<string, Fail>): boolean {
  return r.kind === 'failure' && r.error._tag === 'Gone';
}
```
```ts
import { recover } from '@better-effect/core';
export const safe = recover(load, {
  NotFound: (e) => (e.name === 'NotFound' ? 'missing' : 'other'),
});
export function code(r: Outcome<string, Fail>): boolean {
  return r.kind === 'failure' && r.error.name === 'Gone';
}
```

```gherkin
@rule:migrate-tagged-error @fix:auto @T-1172 @DL-58
Scenario: a data class keeps its read: data uses `kind`, failures use `name`
  Given a tagged data class and a function whose parameter is typed with it
  When the rule runs with --fix
  Then only the class is converted, the `_tag` read on the data value is not touched
```
```ts
class Circle extends Data.TaggedClass('Circle')<{ r: number }> {}
function isCircle(c: Circle): boolean {
  return c._tag === 'Circle';
}
```
```ts
class Circle {
  readonly kind = 'Circle';
  readonly r: number;
  constructor(fields: { r: number }) {
    this.r = fields.r;
  }
}
function isCircle(c: Circle): boolean {
  return c._tag === 'Circle';
}
```

## Serialisation notes (T-1172, D-H7-13)

```gherkin
@rule:migrate-tagged-error @fix:none @T-1172 @D-H7-13
Scenario: JSON.stringify of a proven failure is a note only
  Given a failed outcome checked with `kind === 'failure'`, and a failure class instance narrowed by instanceof
  When the rule runs
  Then it reports `noteErrorWire` on each call and the text does not change
```
```ts
class Gone extends NamedError('Gone') {}
export function wire(r: Outcome<string, Fail>, e: unknown): string[] {
  const a = r.kind === 'failure' ? JSON.stringify(r.error) : '';
  const b = e instanceof Gone ? JSON.stringify(e) : '';
  return [a, b];
}
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-tagged-error @fix:none @D-YE-05
Scenario: already migrated
  Given `class X extends NamedError('X') {}`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
class X extends NamedError('X') {}
```

```gherkin
@rule:migrate-tagged-error @fix:none @D-YE-05
Scenario: a class that extends something unrelated named NamedError
  Given `NamedError` is a local function, not an effect member
  When the rule runs
  Then there is no report
```
```ts
const Base = { NamedError: (t: string) => class {} };
class X extends Base.NamedError('X') {}
```

```gherkin
@rule:migrate-tagged-error @fix:none @T-1172 @DL-58
Scenario: a read on a value of unknown provenance is left alone
  Given comparisons on parameters with no annotation, an interface, or a class that is not a failure class
  When the rule runs
  Then there is no report
```
```ts
interface Plain { _tag: string }
class Box {
  readonly _tag = 'Box';
  same() { return this._tag === 'Box'; }
}
export const a = (x: unknown) => x._tag === 'A';
export const b = (x: Plain) => x._tag === 'A';
export const c = (x: Box) => x._tag === 'Box';
```

```gherkin
@rule:migrate-tagged-error @fix:none @T-1172 @DL-58
Scenario: a read that is not a comparison or a switch is left alone (exceptional)
  Given a failure-class parameter whose tag is copied into a variable, and a static member that reads `this._tag`
  When the rule runs
  Then there is no report on the reads (only `no-underscore-tag` suggests there)
```
```ts
class Gone extends NamedError('Gone') {
  static kind() { return this._tag === 'Gone'; }
}
export const a = (e: Gone) => e._tag;
```

```gherkin
@rule:migrate-tagged-error @fix:none @T-1172 @DL-58
Scenario: a guard that does not narrow, a nested function and a shadowing name are not proofs (exceptional)
  Given an instanceof test on an unrelated class, a read in a callback of the guarded branch, and a parameter annotated with a type that is not a failure class
  When the rule runs
  Then there is no report
```
```ts
class Gone extends NamedError('Gone') {}
export function f(e: unknown, g: unknown, h: Other) {
  if (e instanceof Other) return e._tag === 'Gone';
  if (g instanceof Gone) return [1].map(() => g._tag === 'Gone');
  return h._tag === 'Gone';
}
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
  Then the output is `class X extends NamedError('X')<{ n: number }> {}` byte for byte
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
import { report } from '../support/cases.ts';
import { migrateTaggedErrorRule } from '../../src/rules/migrate-tagged-error.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-tagged-error] already migrated',
    code: "class X extends NamedError('X') {}",
  },
  {
    name: '[migrate-tagged-error] a class that extends something unrelated named NamedError',
    code: lines(
      'const Base = { NamedError: (t: string) => class {} };',
      "class X extends Base.NamedError('X') {}",
    ),
  },
  {
    name: '[migrate-tagged-error] a read on a value of unknown provenance is left alone',
    code: lines(
      'interface Plain { _tag: string }',
      'class Box {',
      "  readonly _tag = 'Box';",
      "  same() { return this._tag === 'Box'; }",
      '}',
      "export const a = (x: unknown) => x._tag === 'A';",
      "export const b = (x: Plain) => x._tag === 'A';",
      "export const c = (x: Box) => x._tag === 'Box';",
    ),
  },
  {
    name: '[migrate-tagged-error] a read that is not a comparison or a switch is left alone (exceptional)',
    code: lines(
      "class Gone extends NamedError('Gone') {",
      "  static kind() { return this._tag === 'Gone'; }",
      '}',
      'export const a = (e: Gone) => e._tag;',
    ),
  },
  {
    name: '[migrate-tagged-error] a guard that does not narrow, a nested function and a non-failure annotation are not proofs (exceptional)',
    code: lines(
      "class Gone extends NamedError('Gone') {}",
      'export function f(e: unknown, g: unknown, h: Other) {',
      "  if (e instanceof Other) return e._tag === 'Gone';",
      "  if (g instanceof Gone) return [1].map(() => g._tag === 'Gone');",
      "  return h._tag === 'Gone';",
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] JSON.stringify of a value of unknown provenance is not noted',
    code: 'export const a = (x: unknown) => JSON.stringify(x);',
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-tagged-error] the fields type argument is kept',
    code: "class NotFound extends Data.TaggedError('NotFound')<{ readonly id: string }> {}",
    errors: [report('autoTaggedError')],
    output: "class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}",
  },
  {
    name: '[migrate-tagged-error] no type argument',
    code: "class Unseeded extends Data.TaggedError('Unseeded') {}",
    errors: [report('autoTaggedError')],
    output: "class Unseeded extends NamedError('Unseeded') {}",
  },
  {
    name: '[migrate-tagged-error] class body members are untouched',
    code: "class E extends Data.TaggedError('E')<{ n: number }> { get twice() { return this.n * 2 } }",
    errors: [report('autoTaggedError')],
    output: "class E extends NamedError('E')<{ n: number }> { get twice() { return this.n * 2 } }",
  },
  {
    name: '[migrate-tagged-error] a tag that differs from the class name is kept',
    code: "class A extends Data.TaggedError('B') {}",
    errors: [report('autoTaggedError')],
    output: "class A extends NamedError('B') {}",
  },
  {
    name: '[migrate-tagged-error] a namespace import of effect/Data',
    code: lines("import * as Data from 'effect/Data';", "class X extends Data.TaggedError('X') {}"),
    errors: [report('autoTaggedError')],
    output: lines("import * as Data from 'effect/Data';", "class X extends NamedError('X') {}"),
  },
  {
    name: '[migrate-tagged-error] an aliased Data namespace is recognised',
    code: "import { Data as D } from 'effect';\nclass X extends D.TaggedError('X')<{ cause: unknown }> {}",
    errors: [report('autoTaggedError')],
    output:
      "import { Data as D } from 'effect';\nclass X extends NamedError('X')<{ cause: unknown }> {}",
  },
  {
    name: '[migrate-tagged-error] a computed tag expression is copied verbatim',
    code: 'class X extends Data.TaggedError(TAG) {}',
    errors: [report('autoTaggedError')],
    output: 'class X extends NamedError(TAG) {}',
  },
  {
    name: '[migrate-tagged-error] legacy and current AST names for type arguments give the same fix',
    code: "class X extends Data.TaggedError('X')<{ n: number }> {}",
    errors: [report('autoTaggedError')],
    output: "class X extends NamedError('X')<{ n: number }> {}",
  },
  {
    name: '[migrate-tagged-error] a class expression assigned to a const',
    code: "export const Gone = class extends Data.TaggedError('Gone') {};",
    errors: [report('autoTaggedError')],
    output: "export const Gone = class extends NamedError('Gone') {};",
  },
  {
    name: '[migrate-tagged-error] an exported default class',
    code: "export default class extends Data.TaggedError('Z') {}",
    errors: [report('autoTaggedError')],
    output: "export default class extends NamedError('Z') {}",
  },
  {
    name: '[migrate-tagged-error] Data.Error gains the class name as tag',
    code: 'class Oops extends Data.Error<{ m: string }> {}',
    errors: [report('autoDataError')],
    output: "class Oops extends NamedError('Oops')<{ m: string }> {}",
  },
  {
    name: '[migrate-tagged-error] Data.Error without a type argument',
    code: 'class Plain extends Data.Error {}',
    errors: [report('autoDataError')],
    output: "class Plain extends NamedError('Plain') {}",
  },
  {
    name: '[migrate-tagged-error] Data.Error on a class expression assigned to a const uses the const name',
    code: lines(
      'const E = class extends Data.Error {};',
      'export const Gone = class extends Data.Error<{ id: string }> {};',
    ),
    errors: [report('autoDataError'), report('autoDataError')],
    output: lines(
      "const E = class extends NamedError('E') {};",
      "export const Gone = class extends NamedError('Gone')<{ id: string }> {};",
    ),
  },
  {
    name: '[migrate-tagged-error] Data.TaggedClass becomes a plain class with kind and fields',
    code: "class Circle extends Data.TaggedClass('Circle')<{ r: number; label?: string }> {}",
    errors: [report('autoTaggedClass')],
    output: lines(
      'class Circle {',
      "  readonly kind = 'Circle';",
      '  readonly r: number;',
      '  readonly label?: string;',
      '  constructor(fields: { r: number; label?: string }) {',
      '    this.r = fields.r;',
      '    this.label = fields.label;',
      '  }',
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] Data.TaggedClass without fields and with body members',
    code: lines(
      "class Bare extends Data.TaggedClass('Bare') {}",
      "class Box extends Data.TaggedClass('Box')<{ n: number }> { get twice() { return this.n * 2; } }",
    ),
    errors: [report('autoTaggedClass'), report('autoTaggedClass')],
    output: lines(
      'class Bare {',
      "  readonly kind = 'Bare';",
      '}',
      'class Box {',
      "  readonly kind = 'Box';",
      '  readonly n: number;',
      '  constructor(fields: { n: number }) {',
      '    this.n = fields.n;',
      '  }',
      '  get twice() { return this.n * 2; }',
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] Data.Class becomes a plain class and notes the lost structural equality',
    code: 'class Point extends Data.Class<{ x: number }> {}',
    errors: [report('autoDataClass'), report('noteEquality')],
    output: lines(
      'class Point {',
      '  readonly x: number;',
      '  constructor(fields: { x: number }) {',
      '    this.x = fields.x;',
      '  }',
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] an exported class keeps its export keyword',
    code: "export class Tick extends Data.TaggedClass('Tick')<{ at: number }> {}",
    errors: [report('autoTaggedClass')],
    output: lines(
      'export class Tick {',
      "  readonly kind = 'Tick';",
      '  readonly at: number;',
      '  constructor(fields: { at: number }) {',
      '    this.at = fields.at;',
      '  }',
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] Data.Error on a truly anonymous class expression',
    code: 'register(class extends Data.Error {});',
    errors: [report('fallbackAnonymous')],
    output: null,
  },
  {
    name: '[migrate-tagged-error] data class fields that are not an object type literal',
    code: lines(
      "class A extends Data.TaggedClass('A')<Fields> {}",
      'class B extends Data.Class<One & Two> {}',
    ),
    errors: [report('fallbackDataFields'), report('fallbackDataFields')],
    output: null,
  },
  {
    name: '[migrate-tagged-error] Schema.TaggedError is reported with a guide link',
    code: "class P extends Schema.TaggedError<P>()('P', {}) {}",
    errors: [report('fallbackSchemaError')],
    output: null,
  },
  {
    name: '[migrate-tagged-error] a comparison on a parameter typed with a same-file failure class',
    code: lines(
      "class NotFound extends Data.TaggedError('NotFound')<{ id: string }> {}",
      'function isMissing(e: NotFound): boolean {',
      "  return e._tag === 'NotFound';",
      '}',
    ),
    errors: [report('autoTaggedError'), report('autoErrorTagRead')],
    output: lines(
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'function isMissing(e: NotFound): boolean {',
      "  return e.name === 'NotFound';",
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] a switch on the tag of an instanceof-narrowed value, in the branch only',
    code: lines(
      "class Gone extends NamedError('Gone') {}",
      'export function code(e: unknown): number {',
      '  if (e instanceof Gone) {',
      '    switch (e._tag) {',
      "      case 'Gone':",
      '        return 1;',
      '    }',
      '  }',
      "  return e._tag === 'Gone' ? 2 : 0;",
      '}',
    ),
    errors: [report('autoErrorTagRead')],
    output: lines(
      "class Gone extends NamedError('Gone') {}",
      'export function code(e: unknown): number {',
      '  if (e instanceof Gone) {',
      '    switch (e.name) {',
      "      case 'Gone':",
      '        return 1;',
      '    }',
      '  }',
      "  return e._tag === 'Gone' ? 2 : 0;",
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] an instanceof guard joined with && and a conditional expression',
    code: lines(
      "class Gone extends NamedError('Gone') {}",
      "export const a = (e: unknown) => e instanceof Gone && e._tag === 'Gone';",
      "export const b = (e: unknown) => (e instanceof Gone ? e._tag !== 'Gone' : false);",
    ),
    errors: [report('autoErrorTagRead'), report('autoErrorTagRead')],
    output: lines(
      "class Gone extends NamedError('Gone') {}",
      "export const a = (e: unknown) => e instanceof Gone && e.name === 'Gone';",
      "export const b = (e: unknown) => (e instanceof Gone ? e.name !== 'Gone' : false);",
    ),
  },
  {
    name: '[migrate-tagged-error] `this` in an instance member of a failure class',
    code: lines(
      'class Gone extends Data.Error {',
      '  get isGone() {',
      "    return this._tag === 'Gone';",
      '  }',
      '}',
    ),
    errors: [report('autoDataError'), report('autoErrorTagRead')],
    output: lines(
      "class Gone extends NamedError('Gone') {",
      '  get isGone() {',
      "    return this.name === 'Gone';",
      '  }',
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] the optional and bracket forms keep their shape',
    code: lines(
      "class Gone extends NamedError('Gone') {}",
      "export const a = (e: Gone) => e?._tag === 'Gone';",
      "export const b = (e: Gone) => e['_tag'] === 'Gone';",
    ),
    errors: [report('autoErrorTagRead'), report('autoErrorTagRead')],
    output: lines(
      "class Gone extends NamedError('Gone') {}",
      "export const a = (e: Gone) => e?.name === 'Gone';",
      "export const b = (e: Gone) => e.name === 'Gone';",
    ),
  },
  {
    name: '[migrate-tagged-error] a handler of core recover and a failed outcome',
    code: lines(
      "import { recover } from '@better-effect/core';",
      'export const safe = recover(load, {',
      "  NotFound: (e) => (e._tag === 'NotFound' ? 'missing' : 'other'),",
      '});',
      'export function code(r: Outcome<string, Fail>): boolean {',
      "  return r.kind === 'failure' && r.error._tag === 'Gone';",
      '}',
    ),
    errors: [report('autoErrorTagRead'), report('autoErrorTagRead')],
    output: lines(
      "import { recover } from '@better-effect/core';",
      'export const safe = recover(load, {',
      "  NotFound: (e) => (e.name === 'NotFound' ? 'missing' : 'other'),",
      '});',
      'export function code(r: Outcome<string, Fail>): boolean {',
      "  return r.kind === 'failure' && r.error.name === 'Gone';",
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] a data class keeps its read: data uses kind, failures use name',
    code: lines(
      "class Circle extends Data.TaggedClass('Circle')<{ r: number }> {}",
      'function isCircle(c: Circle): boolean {',
      "  return c._tag === 'Circle';",
      '}',
    ),
    errors: [report('autoTaggedClass')],
    output: lines(
      'class Circle {',
      "  readonly kind = 'Circle';",
      '  readonly r: number;',
      '  constructor(fields: { r: number }) {',
      '    this.r = fields.r;',
      '  }',
      '}',
      'function isCircle(c: Circle): boolean {',
      "  return c._tag === 'Circle';",
      '}',
    ),
  },
  {
    name: '[migrate-tagged-error] JSON.stringify of a proven failure is a note only',
    code: lines(
      "class Gone extends NamedError('Gone') {}",
      'export function wire(r: Outcome<string, Fail>, e: unknown): string[] {',
      "  const a = r.kind === 'failure' ? JSON.stringify(r.error) : '';",
      "  const b = e instanceof Gone ? JSON.stringify(e) : '';",
      '  return [a, b];',
      '}',
    ),
    errors: [report('noteErrorWire'), report('noteErrorWire')],
    output: null,
  },
];

runRuleCases(
  'migrate-tagged-error',
  migrateTaggedErrorRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
