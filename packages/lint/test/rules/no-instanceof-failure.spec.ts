/*
# Feature: yagni-effect/no-instanceof-failure (packages/lint, src/rules/no-instanceof-failure.ts)

Task T-906 (lint backlog batch A, REPLAN 2026-11-30). Catalogue row: #8 `no-instanceof-failure` (QG-10 G1; S-core-18, S-schema-16, S-core-20), severity error, needs syntax-subset, fix `fix`, engine L1, preset R. Task T-1124 (H7, REPLAN-h7 wave 3): the fix writes the H7 discriminant `name` (DL-58, PC-118, DV-35; catalogue text from T-1120, kit keys from T-1121). Rule name in configs: `@better-effect/no-instanceof-failure` (until PT-01 the prefix is `yagni-effect/`). Unit tests are generated from this BDD description.

A failure is told apart by its tag. `instanceof` compares class identity, which breaks when the failure crossed a process, a wire or a second copy of the package. The rule finds `instanceof` on a failure class it can recognise in the file and rewrites it to a tag comparison when that rewrite is certain to compile.

Message id and text (catalogue, "what is wrong. Fix: how"):
- `instanceofFailure`: "`instanceof` on a tagged failure breaks when the failure crossed a process or a second package copy. Fix: compare `e.name === 'Name'`." Data `{ name }` is the class name (not part of the text). Reported on the `instanceof` binary expression: the position is the start of its left operand, also when it sits inside `!( ... )`. Autofix when all conditions below hold (`@fix:auto`), otherwise report only.

Rule contract:
- Failure classes, found by name resolution inside the file (the right operand must be a plain identifier): (a) a class declared in the file whose base is `NamedError(...)` imported from `@better-effect/core` (alias aware), its tag is the argument of `NamedError`, not the class name; (b) a class declared in the file that extends a class of kind (a) or (b) (a derived class, tag inherited); (c) `TimeoutLimitError` imported from `@better-effect/core` (tag `'TimeoutLimitError'`); (d) an identifier listed in the option `failureClasses`. An imported class of another module, `Error` and its subclasses, a member expression (`ns.Cls`) or anything else on the right is not judged (S-lint-04: no false positive without types).
- Option `failureClasses` (string array, default exported constant `DEFAULT_FAILURE_CLASSES = []`): extra identifiers treated as failure classes. An identifier listed there that is not a class of kind (a)-(c) has no known tag, so it is reported without fix.
- Fix `x instanceof C` to `x.name === 'Tag'` and `!(x instanceof C)` to `x.name !== 'Tag'` (the whole `!( ... )` is replaced; the key is `FAILURE_TAG_KEYS[0]`, the H7 failure discriminant `name` (DL-58, DV-35, ⚑ LB-03), also in a file that still reads the legacy `_tag`; the rule never rewrites existing `_tag` reads, that is `no-underscore-tag`'s job; the tag is written with single quotes). The fix is offered only when all hold, otherwise the report stays without fix: (1) the class is of kind (a) or (c), not a derived class (b), because `name` of a base matches the subclass too and the rewrite would widen the test; (2) the tag is a string literal in `NamedError(...)`; (3) the left operand is a plain identifier bound in the file to a parameter or `const`/`let` declaration whose type annotation is a failure class of kind (a) or (c), or a union of them (so `e.name` compiles and narrows); a `catch` parameter, an annotation `unknown`, a missing annotation, a call, `new`, an assignment, `await` or any other expression on the left never gets a fix (the member access would not compile, or the expression would run twice or change meaning).
- Syntax only (the origin of the class is found by name resolution inside the file); `@typed` does not apply. Identical in oxlint, ESLint 10 and rslint. Idempotent: the output has no `instanceof` on a failure class left.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then output when a fix applies). Positions are 1-based line:column with the text that starts there (`at L:C covering "text"`). Sources import `NamedError` from `@better-effect/core` because the rule only trusts classes it can trace to core.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-instanceof-failure` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And the option `failureClasses` is empty unless a scenario says otherwise
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10 @S-core-18
Scenario: `e instanceof NotFound` on a typed parameter is rewritten to a tag comparison
  Given the source below
  When the rule runs
  Then it reports `instanceofFailure` at 5:7 covering "e instanceof NotFound" with data `{ name: 'NotFound' }`
  And applying the fix gives the second block
  And the rest of the file is unchanged
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}
export function label(e: NotFound | Gone): string {
  if (e instanceof NotFound) {
    return `missing ${e.id}`;
  }
  return `gone ${e.id}`;
}
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}
export function label(e: NotFound | Gone): string {
  if (e.name === 'NotFound') {
    return `missing ${e.id}`;
  }
  return `gone ${e.id}`;
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10
Scenario: `!(e instanceof NotFound)` is rewritten to `e.name !== 'NotFound'`
  Given the source below
  When the rule runs
  Then it reports `instanceofFailure` at 5:12 covering "e instanceof NotFound" with data `{ name: 'NotFound' }`
  And applying the fix replaces the whole negated expression and gives the second block
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}
export function isOther(e: NotFound | Gone): boolean {
  return !(e instanceof NotFound);
}
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}
export function isOther(e: NotFound | Gone): boolean {
  return e.name !== 'NotFound';
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10 @S-core-20
Scenario: the tag differs from the class name, the fix uses the tag
  Given the source below
  When the rule runs
  Then it reports `instanceofFailure` at 4:53 covering "e instanceof Gone" with data `{ name: 'Gone' }`
  And applying the fix gives the second block, with `'NotFound'` (the `NamedError` argument) and not `'Gone'`
```
```ts
import { NamedError } from '@better-effect/core';
class Gone extends NamedError('NotFound')<{}> {}
class Other extends NamedError('Other')<{}> {}
export const isGone = (e: Gone | Other): boolean => e instanceof Gone;
```
```ts
import { NamedError } from '@better-effect/core';
class Gone extends NamedError('NotFound')<{}> {}
class Other extends NamedError('Other')<{}> {}
export const isGone = (e: Gone | Other): boolean => e.name === 'NotFound';
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10
Scenario: core `TimeoutLimitError` is a failure class with tag `TimeoutLimitError`
  Given the source below
  When the rule runs
  Then it reports `instanceofFailure` at 3:69 covering "e instanceof TimeoutLimitError" with data `{ name: 'TimeoutLimitError' }`
  And applying the fix gives the second block
```
```ts
import { NamedError, TimeoutLimitError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{}> {}
export const isLate = (e: TimeoutLimitError | NotFound): boolean => e instanceof TimeoutLimitError;
```
```ts
import { NamedError, TimeoutLimitError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{}> {}
export const isLate = (e: TimeoutLimitError | NotFound): boolean => e.name === 'TimeoutLimitError';
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
Scenario: inside `catch (e)` the report stays without fix
  Given the source below
  When the rule runs
  Then it reports `instanceofFailure` at 7:9 covering "e instanceof NotFound"
  And no fix is offered, because `e` is `unknown` there and `e.name` would not compile
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{}> {}
export function guard(work: () => void): boolean {
  try {
    work();
  } catch (e) {
    if (e instanceof NotFound) return true;
  }
  return false;
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
Scenario: an operand with side effects is reported without fix
  Given the source below
  When the rule runs
  Then it reports `instanceofFailure` at 5:10 covering "getError() instanceof NotFound"
  And no fix is offered, because writing the call twice would run it twice
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{}> {}
declare function getError(): NotFound | Error;
export function check(): boolean {
  return getError() instanceof NotFound;
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
Scenario: an operand annotated `unknown`, or without any annotation, is reported without fix
  Given the source below
  When the rule runs
  Then it reports `instanceofFailure` at 5:12 covering "value instanceof NotFound"
  And it reports `instanceofFailure` at 12:10 covering "value instanceof NotFound"
  And no fix is offered for either
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{}> {}
export function known(value: unknown): boolean {
  if (typeof value === 'object') {
    return value instanceof NotFound;
  }
  return false;
}
declare function make(): NotFound | Error;
export function inferred(): boolean {
  const value = make();
  return value instanceof NotFound;
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
Scenario: a derived failure class is reported without fix, because the base tag would also match the subclass
  Given the source below
  When the rule runs
  Then it reports `instanceofFailure` at 5:10 covering "e instanceof Specific" with data `{ name: 'Specific' }`
  And no fix is offered
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{}> {}
class Specific extends NotFound {}
export function check(e: NotFound): boolean {
  return e instanceof Specific;
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
Scenario: a `NamedError` class whose tag is not a literal is reported without fix
  Given the source below
  When the rule runs
  Then it reports `instanceofFailure` at 5:10 covering "e instanceof Dynamic"
  And no fix is offered, because the tag text is unknown
```
```ts
import { NamedError } from '@better-effect/core';
declare const tag: 'Dynamic';
class Dynamic extends NamedError(tag)<{}> {}
export function check(e: Dynamic | Error): boolean {
  return e instanceof Dynamic;
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10 @⚑LB-03
Scenario: valid, `Error`, a class of another module, a class that only extends `Error` and a member operand are not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { Remote } from 'remote-library';
declare const lib: { readonly Failure: new () => Error };
class Plain extends Error {}
export function check(e: unknown): number {
  if (e instanceof Error) return 1;
  if (e instanceof Remote) return 2;
  if (e instanceof Plain) return 3;
  if (e instanceof lib.Failure) return 4;
  if (e instanceof Date) return 5;
  return 0;
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
Scenario: option `failureClasses` names an imported class, which is reported without fix (its tag is unknown)
  Given the option `failureClasses` is `['ApiDown']`
  And the source below
  When the rule runs
  Then it reports `instanceofFailure` at 4:10 covering "e instanceof ApiDown" with data `{ name: 'ApiDown' }`
  And it does not report `e instanceof Remote`
  And no fix is offered
```
```ts
import { ApiDown, Remote } from 'remote-library';
export function check(e: unknown): number {
  if (e instanceof Remote) return 0;
  return e instanceof ApiDown ? 1 : 2;
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
Scenario: the option schema accepts a string list and rejects anything else
  Given the option objects `{}` and `{ failureClasses: ['ApiDown', 'Remote'] }`
  Then the schema accepts both
  And the schema rejects `{ failureClasses: 'ApiDown' }`, `{ failureClasses: [1] }` and `{ unknown: true }`
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10
Scenario: same output in all hosts
  Given the source below, with two comparisons in one expression
  When the rule runs
  Then the rule runs with --fix in oxlint, ESLint 10 and rslint
  And every host reports `instanceofFailure` at 5:10 covering "e instanceof A" and at 5:28 covering "e instanceof B" with the same message text
  And every host produces the second block
```
```ts
import { NamedError } from '@better-effect/core';
class A extends NamedError('A')<{}> {}
class B extends NamedError('B')<{}> {}
export function oneOfTwo(e: A | B): boolean {
  return e instanceof A || e instanceof B;
}
```
```ts
import { NamedError } from '@better-effect/core';
class A extends NamedError('A')<{}> {}
class B extends NamedError('B')<{}> {}
export function oneOfTwo(e: A | B): boolean {
  return e.name === 'A' || e.name === 'B';
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10
Scenario: idempotent second pass
  Given the output of the scenario "`e instanceof NotFound` on a typed parameter is rewritten to a tag comparison"
  When the rule runs
  Then the rule runs again on the output
  And it reports nothing and applies nothing
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10 @H7 @DL-58 @PC-118 @DV-35
Scenario: [H7] on H7 code that already reads `e.name`, `instanceof` is reported and the fix writes `e.name === 'NotFound'`
  Given the source below, an H7 failure class whose code tells failures apart by `name`
  When the rule runs
  Then it reports `instanceofFailure` at 6:10 covering "e instanceof NotFound" with data `{ name: 'NotFound' }`
  And applying the fix gives the second block, where the comparison uses the key `name` and not `_tag`
  And the existing `e.name` read is unchanged
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}
export function label(e: NotFound | Gone): string {
  if (e.name === 'Gone') return `gone ${e.id}`;
  return e instanceof NotFound ? `missing ${e.id}` : 'other';
}
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}
export function label(e: NotFound | Gone): string {
  if (e.name === 'Gone') return `gone ${e.id}`;
  return e.name === 'NotFound' ? `missing ${e.id}` : 'other';
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10 @H7 @DL-58 @⚑LB-03
Scenario: [H7] a legacy file that still reads `_tag` is still reported, the fix writes `name` and leaves the `_tag` read alone
  Given the source below, which still compares `e._tag` in one place
  When the rule runs
  Then it reports `instanceofFailure` at 6:9 covering "e instanceof NotFound" with data `{ name: 'NotFound' }`
  And applying the fix replaces the whole negated expression with `e.name !== 'NotFound'` and gives the second block
  And the legacy `e._tag === 'Gone'` read is not touched by this rule
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}
export function label(e: NotFound | Gone): string {
  if (e._tag === 'Gone') return `gone ${e.id}`;
  if (!(e instanceof NotFound)) return 'other';
  return `missing ${e.id}`;
}
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}
export function label(e: NotFound | Gone): string {
  if (e._tag === 'Gone') return `gone ${e.id}`;
  if (e.name !== 'NotFound') return 'other';
  return `missing ${e.id}`;
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10 @H7 @DL-58
Scenario: [H7] valid, H7 code that compares `e.name` or `e['name']` and never uses `instanceof` is silent
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}
export function label(e: NotFound | Gone): string {
  if (e.name === 'NotFound') return `missing ${e.id}`;
  if (e['name'] !== 'Gone') return 'other';
  return `gone ${e.id}`;
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10 @H7 @S-lint-04
Scenario: [H7] exceptional, a computed key: a computed member on the right is not judged, a computed member on the left is reported without fix
  Given the source below
  When the rule runs
  Then `e instanceof failures['NotFound']` is not judged, because the right operand is not a plain identifier
  And it reports `instanceofFailure` at 6:7 covering "holder[key] instanceof NotFound" with data `{ name: 'NotFound' }`
  And no fix is offered, because the left operand is not a plain identifier (`holder[key].name` would read the key twice)
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
const failures = { NotFound };
export function check(e: NotFound, holder: { [key: string]: NotFound }, key: string): number {
  if (e instanceof failures['NotFound']) return 1;
  if (holder[key] instanceof NotFound) return 2;
  return 0;
}
```

```gherkin
@rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10 @H7
Scenario: [H7] exceptional, spread: a value from a spread array or a spread object literal is reported without fix
  Given the source below
  When the rule runs
  Then it reports `instanceofFailure` at 4:45 covering "x instanceof NotFound" and at 5:10 covering "{ ...e } instanceof NotFound", both with data `{ name: 'NotFound' }`
  And no fix is offered, because `x` has no type annotation and `{ ...e }` is not a plain identifier (a spread copy loses the class, so `instanceof` is always false there)
```
```ts
import { NamedError } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export function count(errors: readonly NotFound[], e: NotFound): number {
  const missing = [...errors].filter((x) => x instanceof NotFound).length;
  return { ...e } instanceof NotFound ? missing + 1 : missing;
}
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noInstanceofFailureRule } from '../../src/rules/no-instanceof-failure.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10 @⚑LB-03
  {
    name: '[no-instanceof-failure] valid, `Error`, a class of another module, a class that only extends `Error` and a member operand are not judged',
    code: lines(
      "import { Remote } from 'remote-library';",
      'declare const lib: { readonly Failure: new () => Error };',
      'class Plain extends Error {}',
      'export function check(e: unknown): number {',
      '  if (e instanceof Error) return 1;',
      '  if (e instanceof Remote) return 2;',
      '  if (e instanceof Plain) return 3;',
      '  if (e instanceof lib.Failure) return 4;',
      '  if (e instanceof Date) return 5;',
      '  return 0;',
      '}',
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10 @H7 @DL-58
  {
    name: "[no-instanceof-failure] [H7] valid, H7 code that compares `e.name` or `e['name']` and never uses `instanceof` is silent",
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      "  if (e.name === 'NotFound') return `missing ${e.id}`;",
      "  if (e['name'] !== 'Gone') return 'other';",
      '  return `gone ${e.id}`;',
      '}',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10 @S-core-18
  {
    name: '[no-instanceof-failure] `e instanceof NotFound` on a typed parameter is rewritten to a tag comparison',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      '  if (e instanceof NotFound) {',
      '    return `missing ${e.id}`;',
      '  }',
      '  return `gone ${e.id}`;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 7, { name: 'NotFound' })],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      "  if (e.name === 'NotFound') {",
      '    return `missing ${e.id}`;',
      '  }',
      '  return `gone ${e.id}`;',
      '}',
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10
  {
    name: "[no-instanceof-failure] `!(e instanceof NotFound)` is rewritten to `e.name !== 'NotFound'`",
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function isOther(e: NotFound | Gone): boolean {',
      '  return !(e instanceof NotFound);',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 12, { name: 'NotFound' })],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function isOther(e: NotFound | Gone): boolean {',
      "  return e.name !== 'NotFound';",
      '}',
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10 @S-core-20
  {
    name: '[no-instanceof-failure] the tag differs from the class name, the fix uses the tag',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class Gone extends NamedError('NotFound')<{}> {}",
      "class Other extends NamedError('Other')<{}> {}",
      'export const isGone = (e: Gone | Other): boolean => e instanceof Gone;',
    ),
    errors: [reportAt('instanceofFailure', 4, 53, { name: 'Gone' })],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class Gone extends NamedError('NotFound')<{}> {}",
      "class Other extends NamedError('Other')<{}> {}",
      "export const isGone = (e: Gone | Other): boolean => e.name === 'NotFound';",
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10
  {
    name: '[no-instanceof-failure] core `TimeoutLimitError` is a failure class with tag `TimeoutLimitError`',
    code: lines(
      "import { NamedError, TimeoutLimitError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {}",
      'export const isLate = (e: TimeoutLimitError | NotFound): boolean => e instanceof TimeoutLimitError;',
    ),
    errors: [reportAt('instanceofFailure', 3, 69, { name: 'TimeoutLimitError' })],
    output: lines(
      "import { NamedError, TimeoutLimitError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {}",
      "export const isLate = (e: TimeoutLimitError | NotFound): boolean => e.name === 'TimeoutLimitError';",
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
  {
    name: '[no-instanceof-failure] inside `catch (e)` the report stays without fix',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {}",
      'export function guard(work: () => void): boolean {',
      '  try {',
      '    work();',
      '  } catch (e) {',
      '    if (e instanceof NotFound) return true;',
      '  }',
      '  return false;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 7, 9)],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
  {
    name: '[no-instanceof-failure] an operand with side effects is reported without fix',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {}",
      'declare function getError(): NotFound | Error;',
      'export function check(): boolean {',
      '  return getError() instanceof NotFound;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 10)],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
  {
    name: '[no-instanceof-failure] an operand annotated `unknown`, or without any annotation, is reported without fix',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {}",
      'export function known(value: unknown): boolean {',
      "  if (typeof value === 'object') {",
      '    return value instanceof NotFound;',
      '  }',
      '  return false;',
      '}',
      'declare function make(): NotFound | Error;',
      'export function inferred(): boolean {',
      '  const value = make();',
      '  return value instanceof NotFound;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 12), reportAt('instanceofFailure', 12, 10)],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
  {
    name: '[no-instanceof-failure] a derived failure class is reported without fix, because the base tag would also match the subclass',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {}",
      'class Specific extends NotFound {}',
      'export function check(e: NotFound): boolean {',
      '  return e instanceof Specific;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 10, { name: 'Specific' })],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
  {
    name: '[no-instanceof-failure] a `NamedError` class whose tag is not a literal is reported without fix',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "declare const tag: 'Dynamic';",
      'class Dynamic extends NamedError(tag)<{}> {}',
      'export function check(e: Dynamic | Error): boolean {',
      '  return e instanceof Dynamic;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 10)],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10
  {
    name: '[no-instanceof-failure] option `failureClasses` names an imported class, which is reported without fix (its tag is unknown)',
    code: lines(
      "import { ApiDown, Remote } from 'remote-library';",
      'export function check(e: unknown): number {',
      '  if (e instanceof Remote) return 0;',
      '  return e instanceof ApiDown ? 1 : 2;',
      '}',
    ),
    options: [{ failureClasses: ['ApiDown'] }],
    errors: [reportAt('instanceofFailure', 4, 10, { name: 'ApiDown' })],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10
  {
    name: '[no-instanceof-failure] same output in all hosts',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class A extends NamedError('A')<{}> {}",
      "class B extends NamedError('B')<{}> {}",
      'export function oneOfTwo(e: A | B): boolean {',
      '  return e instanceof A || e instanceof B;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 5, 10), reportAt('instanceofFailure', 5, 28)],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class A extends NamedError('A')<{}> {}",
      "class B extends NamedError('B')<{}> {}",
      'export function oneOfTwo(e: A | B): boolean {',
      "  return e.name === 'A' || e.name === 'B';",
      '}',
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10 @H7 @DL-58 @PC-118 @DV-35
  {
    name: "[no-instanceof-failure] [H7] on H7 code that already reads `e.name`, `instanceof` is reported and the fix writes `e.name === 'NotFound'`",
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      "  if (e.name === 'Gone') return `gone ${e.id}`;",
      "  return e instanceof NotFound ? `missing ${e.id}` : 'other';",
      '}',
    ),
    errors: [reportAt('instanceofFailure', 6, 10, { name: 'NotFound' })],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      "  if (e.name === 'Gone') return `gone ${e.id}`;",
      "  return e.name === 'NotFound' ? `missing ${e.id}` : 'other';",
      '}',
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:auto @QG-10 @H7 @DL-58 @⚑LB-03
  {
    name: '[no-instanceof-failure] [H7] a legacy file that still reads `_tag` is still reported, the fix writes `name` and leaves the `_tag` read alone',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      "  if (e._tag === 'Gone') return `gone ${e.id}`;",
      "  if (!(e instanceof NotFound)) return 'other';",
      '  return `missing ${e.id}`;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 6, 9, { name: 'NotFound' })],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class Gone extends NamedError('Gone')<{ id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      "  if (e._tag === 'Gone') return `gone ${e.id}`;",
      "  if (e.name !== 'NotFound') return 'other';",
      '  return `missing ${e.id}`;',
      '}',
    ),
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10 @H7 @S-lint-04
  {
    name: '[no-instanceof-failure] [H7] exceptional, a computed key: a computed member on the right is not judged, a computed member on the left is reported without fix',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'const failures = { NotFound };',
      'export function check(e: NotFound, holder: { [key: string]: NotFound }, key: string): number {',
      "  if (e instanceof failures['NotFound']) return 1;",
      '  if (holder[key] instanceof NotFound) return 2;',
      '  return 0;',
      '}',
    ),
    errors: [reportAt('instanceofFailure', 6, 7, { name: 'NotFound' })],
    output: null,
  },
  // @rule:no-instanceof-failure @phase3 @catalogue:8 @fix:none @QG-10 @H7
  {
    name: '[no-instanceof-failure] [H7] exceptional, spread: a value from a spread array or a spread object literal is reported without fix',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export function count(errors: readonly NotFound[], e: NotFound): number {',
      '  const missing = [...errors].filter((x) => x instanceof NotFound).length;',
      '  return { ...e } instanceof NotFound ? missing + 1 : missing;',
      '}',
    ),
    errors: [
      reportAt('instanceofFailure', 4, 45, { name: 'NotFound' }),
      reportAt('instanceofFailure', 5, 10, { name: 'NotFound' }),
    ],
    output: null,
  },
];

runRuleCases(
  'no-instanceof-failure',
  noInstanceofFailureRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-instanceof-failure options', () => {
  it('[no-instanceof-failure] the option schema accepts a string list', () => {
    expect(acceptsOptions('no-instanceof-failure', noInstanceofFailureRule, [{}])).toBe(true);
    expect(
      acceptsOptions('no-instanceof-failure', noInstanceofFailureRule, [
        { failureClasses: ['ApiDown', 'Remote'] },
      ]),
    ).toBe(true);
  });
  it('[no-instanceof-failure] the option schema rejects anything else', () => {
    expect(
      acceptsOptions('no-instanceof-failure', noInstanceofFailureRule, [
        { failureClasses: 'ApiDown' },
      ]),
    ).toBe(false);
    expect(
      acceptsOptions('no-instanceof-failure', noInstanceofFailureRule, [{ failureClasses: [1] }]),
    ).toBe(false);
    expect(
      acceptsOptions('no-instanceof-failure', noInstanceofFailureRule, [{ unknown: true }]),
    ).toBe(false);
  });
});
