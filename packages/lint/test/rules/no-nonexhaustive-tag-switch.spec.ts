/*
# Feature: yagni-effect/no-nonexhaustive-tag-switch (packages/lint, src/rules/no-nonexhaustive-tag-switch.ts)

Task T-902 (lint backlog batch A, REPLAN 2026-11-30). Catalogue row: #3 `no-nonexhaustive-tag-switch` (QG-10 G1; S-core-21, S-core-26, D-29, D-37), severity warn, needs syntax, fix `fix`, engine L1, preset R. Rule name in configs: `@better-effect/no-nonexhaustive-tag-switch` (until PT-01 the prefix is `yagni-effect/`). Unit tests are generated from this BDD description.

A failure is told apart by its tag, a result by its `kind`. A `switch` over one of them that has no exhaustive `default` lets a new failure or a new outcome fall through silently. The rule asks for a `default` that ends in `<value> satisfies never`, so the compiler lists every missing case. It backs the borrowed `@typescript-eslint/switch-exhaustiveness-check` with an agent message and does not need types.

Message id and text (catalogue, "what is wrong. Fix: how"):
- `nonExhaustiveSwitch`: "A `switch` on `_tag` or `kind` has no exhaustive default, so a new failure falls through silently. Fix: add `default: return x satisfies never;`." No data. Reported on the `switch` statement; the position is the `switch` keyword. Autofix (`@fix:auto`).

Rule contract:
- Judged: a `switch` statement whose discriminant is a member access `obj.key` or `obj['key']` (a string literal in brackets; an optional chain `obj?.key` counts) with `key` in the option `keys`. A plain identifier, a call, `true` or any other expression is not judged.
- Option `keys` (string array, default exported constant `DEFAULT_TAG_SWITCH_KEYS = [...FAILURE_TAG_KEYS, 'kind']`, so `['_tag', 'kind']` today; the kit constant `FAILURE_TAG_KEYS` flips to `['name']` with the DL-58 rename pass, one place, ⚑ LB-03). Passing the option REPLACES the default list. Other keys (`type`, `status`) are not judged unless listed.
- A `switch` is accepted (no report) when it has a `default` clause whose last statement is `<expr> satisfies never;` or `return <expr> satisfies never;`, or is a `throw` statement. Any other `default` (including `default: break;`, `default: return undefined;`, a call of a helper) is reported: the rule never rewrites an existing `default`, so that report has no fix. A `switch` with no `case` clause at all is not judged.
- Autofix: append the last clause `default: return <object> satisfies never;` to the end of the case list, written with the indentation of the last existing clause (body one level deeper, same step as the file). `<object>` is the object of the member discriminant (`e` for `e._tag`, `a.b` for `a.b['kind']`), NOT the discriminant itself: in the default branch the compiler narrows the object to `never`, and `e._tag satisfies never` then fails with "Property does not exist on type never" (checked with TS 5.9). The catalogue text names a generic `x`; this is why the fixed output differs from a literal reading of the text (see Findings of T-902).
- The fix is offered only when all of these hold; otherwise the report stays without fix: (a) the switch is inside a function (a `return` at module top level does not compile); (b) the object of the discriminant is side-effect free (identifiers, `this` and member chains of them; a call such as `load()._tag` would run twice); (c) the last clause ends in an unconditional exit (`return`, `throw`, `break` or `continue` as its last statement), because a last clause that falls through would reach the new `default` and keep the discriminant from narrowing to `never`; (d) there is no `default` yet.
- Syntax only: the rule does not look at imports or types, so a `switch` on a plain object union is judged the same as one on `NamedError` classes. `@typed` does not apply.
- Hosts: identical reports and fix outputs in oxlint (jsPlugins), ESLint 10 and rslint. Idempotent: the fixed output has an exhaustive `default` and reports nothing.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output when a fix applies). Positions are 1-based line:column of the reported node, with the text that starts there (`at L:C covering "text"`). The sources carry no import lines (the rule ignores imports; the spec prepends none).

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-nonexhaustive-tag-switch` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And the option `keys` is the default unless a scenario says otherwise
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10 @S-core-21 @D-29
Scenario: a `switch (e._tag)` with two cases and no default gets `default: return e satisfies never;`
  Given the source below
  When the rule runs
  Then it reports `nonExhaustiveSwitch` at 6:3 covering "switch"
  And applying the fix gives the second block
  And the new clause uses `e`, the object of the discriminant, not `e._tag`
  And indentation and the rest of the file are unchanged
```
```ts
type NotFound = { readonly _tag: 'NotFound'; readonly id: string };
type Gone = { readonly _tag: 'Gone'; readonly id: string };
type Failure = NotFound | Gone;

export function label(e: Failure): string {
  switch (e._tag) {
    case 'NotFound':
      return `missing ${e.id}`;
    case 'Gone':
      return `gone ${e.id}`;
  }
}
```
```ts
type NotFound = { readonly _tag: 'NotFound'; readonly id: string };
type Gone = { readonly _tag: 'Gone'; readonly id: string };
type Failure = NotFound | Gone;

export function label(e: Failure): string {
  switch (e._tag) {
    case 'NotFound':
      return `missing ${e.id}`;
    case 'Gone':
      return `gone ${e.id}`;
    default:
      return e satisfies never;
  }
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10 @S-core-26
Scenario: a `switch (r.kind)` over a run result with no default is reported and fixed
  Given the source below
  When the rule runs
  Then it reports `nonExhaustiveSwitch` at 4:3 covering "switch"
  And applying the fix gives the second block
```
```ts
type Done = { readonly kind: 'ok'; readonly value: number };
type Broken = { readonly kind: 'fail'; readonly reason: string };
export function show(r: Done | Broken): string {
  switch (r.kind) {
    case 'ok':
      return String(r.value);
    case 'fail':
      return r.reason;
  }
}
```
```ts
type Done = { readonly kind: 'ok'; readonly value: number };
type Broken = { readonly kind: 'fail'; readonly reason: string };
export function show(r: Done | Broken): string {
  switch (r.kind) {
    case 'ok':
      return String(r.value);
    case 'fail':
      return r.reason;
    default:
      return r satisfies never;
  }
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10
Scenario: clauses that end in `break` inside a class method: the new clause copies the indentation
  Given the source below
  When the rule runs
  Then it reports `nonExhaustiveSwitch` at 7:5 covering "switch"
  And applying the fix gives the second block
  And the new `default` is indented like the `case` clauses and its body one step deeper
```
```ts
type NotFound = { readonly _tag: 'NotFound'; readonly id: string };
type Gone = { readonly _tag: 'Gone'; readonly id: string };
type Failure = NotFound | Gone;

export class Printer {
  print(e: Failure): void {
    switch (e._tag) {
      case 'NotFound':
        console.log(e.id);
        break;
      case 'Gone':
        console.log('gone');
        break;
    }
  }
}
```
```ts
type NotFound = { readonly _tag: 'NotFound'; readonly id: string };
type Gone = { readonly _tag: 'Gone'; readonly id: string };
type Failure = NotFound | Gone;

export class Printer {
  print(e: Failure): void {
    switch (e._tag) {
      case 'NotFound':
        console.log(e.id);
        break;
      case 'Gone':
        console.log('gone');
        break;
      default:
        return e satisfies never;
    }
  }
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10
Scenario: a bracket discriminant `e['_tag']` on a member chain is fixed with the object chain
  Given the source below
  When the rule runs
  Then it reports `nonExhaustiveSwitch` at 4:3 covering "switch"
  And applying the fix gives the second block
  And the new clause uses `box.failure`, the object of the bracket access
```
```ts
type Failure = { readonly _tag: 'A' } | { readonly _tag: 'B' };
declare const box: { readonly failure: Failure };
export function pick(): number {
  switch (box.failure['_tag']) {
    case 'A':
      return 1;
    case 'B':
      return 2;
  }
}
```
```ts
type Failure = { readonly _tag: 'A' } | { readonly _tag: 'B' };
declare const box: { readonly failure: Failure };
export function pick(): number {
  switch (box.failure['_tag']) {
    case 'A':
      return 1;
    case 'B':
      return 2;
    default:
      return box.failure satisfies never;
  }
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
Scenario: a default that neither throws nor ends in `satisfies never` is reported, never rewritten
  Given the source below
  When the rule runs
  Then it reports `nonExhaustiveSwitch` at 2:3 covering "switch"
  And no fix is offered, because an existing default is the author's decision
```
```ts
export function code(e: { readonly _tag: 'A' } | { readonly _tag: 'B' }): number | undefined {
  switch (e._tag) {
    case 'A':
      return 1;
    default:
      return undefined;
  }
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
Scenario: a default that only breaks, or calls a helper, is reported without fix
  Given the source below
  When the rule runs
  Then it reports `nonExhaustiveSwitch` at 3:3 covering "switch"
  And it reports `nonExhaustiveSwitch` at 11:3 covering "switch"
  And no fix is offered for either
```
```ts
declare function assertNever(value: never): never;
export function first(e: { readonly kind: 'a' } | { readonly kind: 'b' }): void {
  switch (e.kind) {
    case 'a':
      break;
    default:
      break;
  }
}
export function second(e: { readonly kind: 'a' } | { readonly kind: 'b' }): void {
  switch (e.kind) {
    case 'a':
      break;
    default:
      assertNever(e as never);
  }
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
Scenario: valid, a default ending in `satisfies never` or a throw is accepted
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
type Failure = { readonly _tag: 'A' } | { readonly _tag: 'B' };
export function one(e: Failure): number {
  switch (e._tag) {
    case 'A':
      return 1;
    case 'B':
      return 2;
    default:
      return e satisfies never;
  }
}
export function two(e: Failure): void {
  switch (e._tag) {
    case 'A':
      break;
    case 'B':
      break;
    default:
      e satisfies never;
  }
}
export function three(e: Failure): number {
  switch (e._tag) {
    case 'A':
      return 1;
    default:
      throw new Error('unexpected failure');
  }
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
Scenario: valid, a switch on a key that is not listed, on `true` or on a plain identifier is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
declare const shape: { readonly type: 'circle' } | { readonly type: 'square' };
declare const tag: string;
declare const n: number;
export function other(): number {
  switch (shape.type) {
    case 'circle':
      return 1;
  }
  switch (tag) {
    case 'a':
      return 2;
  }
  switch (true) {
    case n > 1:
      return 3;
  }
  return 0;
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
Scenario: a switch at module top level is reported without fix
  Given the source below
  When the rule runs
  Then it reports `nonExhaustiveSwitch` at 3:1 covering "switch"
  And no fix is offered, because a `return` at module top level would not compile
```
```ts
type Failure = { readonly _tag: 'A' } | { readonly _tag: 'B' };
declare const e: Failure;
switch (e._tag) {
  case 'A':
    console.log('a');
    break;
  case 'B':
    console.log('b');
    break;
}
export {};
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
Scenario: a last clause that falls through is reported without fix
  Given the source below
  When the rule runs
  Then it reports `nonExhaustiveSwitch` at 3:3 covering "switch"
  And no fix is offered, because a new default after a fall-through would keep the object from narrowing to `never`
```
```ts
type Failure = { readonly _tag: 'A' } | { readonly _tag: 'B' };
export function run(e: Failure): void {
  switch (e._tag) {
    case 'A':
      console.log('a');
      break;
    case 'B':
      console.log('b');
  }
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
Scenario: a discriminant whose object is a call is reported without fix
  Given the source below
  When the rule runs
  Then it reports `nonExhaustiveSwitch` at 3:3 covering "switch"
  And no fix is offered, because writing the call again in the new clause would run it twice
```
```ts
declare function load(): { readonly _tag: 'A' } | { readonly _tag: 'B' };
export function run(): number {
  switch (load()._tag) {
    case 'A':
      return 1;
    case 'B':
      return 2;
  }
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10 @D-37
Scenario: option `keys: ['status']` makes `switch (r.status)` reportable
  Given the option `keys` is `['status']`
  And the source below
  When the rule runs
  Then it reports `nonExhaustiveSwitch` at 3:3 covering "switch"
  And applying the fix gives the second block
```
```ts
type Reply = { readonly status: 'up' } | { readonly status: 'down' };
export function code(r: Reply): number {
  switch (r.status) {
    case 'up':
      return 1;
    case 'down':
      return 0;
  }
}
```
```ts
type Reply = { readonly status: 'up' } | { readonly status: 'down' };
export function code(r: Reply): number {
  switch (r.status) {
    case 'up':
      return 1;
    case 'down':
      return 0;
    default:
      return r satisfies never;
  }
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10 @D-37
Scenario: option `keys: ['status']` replaces the default list, so `_tag` and `kind` are no longer judged
  Given the option `keys` is `['status']`
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
type Failure = { readonly _tag: 'A' } | { readonly _tag: 'B' };
type Outcome = { readonly kind: 'ok' } | { readonly kind: 'fail' };
export function code(e: Failure, r: Outcome): number {
  switch (e._tag) {
    case 'A':
      return 1;
  }
  switch (r.kind) {
    case 'ok':
      return 2;
  }
  return 0;
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
Scenario: the option schema accepts a string list and rejects anything else
  Given the option objects `{}` and `{ keys: ['_tag', 'kind', 'status'] }`
  Then the schema accepts both
  And the schema rejects `{ keys: 'status' }`, `{ keys: [1] }` and `{ unknown: true }`
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10
Scenario: same output in all hosts
  Given the source below, a `switch` over a union of three tags
  When the rule runs
  Then the rule runs with --fix in oxlint, ESLint 10 and rslint
  And every host reports `nonExhaustiveSwitch` at 2:3 covering "switch" with the same message text
  And every host produces the second block
```
```ts
export function weight(e: { readonly _tag: 'S' } | { readonly _tag: 'M' } | { readonly _tag: 'L' }): number {
  switch (e._tag) {
    case 'S':
      return 1;
    case 'M':
      return 2;
    case 'L':
      return 3;
  }
}
```
```ts
export function weight(e: { readonly _tag: 'S' } | { readonly _tag: 'M' } | { readonly _tag: 'L' }): number {
  switch (e._tag) {
    case 'S':
      return 1;
    case 'M':
      return 2;
    case 'L':
      return 3;
    default:
      return e satisfies never;
  }
}
```

```gherkin
@rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10
Scenario: idempotent second pass
  Given the output of the scenario "a `switch (e._tag)` with two cases and no default gets `default: return e satisfies never;`"
  When the rule runs
  Then the rule runs again on the output
  And it reports nothing and applies nothing
```

## H7 `name` discriminant and the four-kind result (T-1122)

```gherkin
@rule:no-nonexhaustive-tag-switch @catalogue:3 @fix:auto @DL-58 @PC-118
Scenario: a `switch (e.name)` over a failure union gets `default: return e satisfies never;`
  Given failures declared as `class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}`
  And a function that switches on `e.name` with a case per failure and no default
  When the rule runs
  Then it reports `nonExhaustiveSwitch` on the `switch`
  And applying the fix appends `default: return e satisfies never;` using the object `e`, not `e.name`
```

```gherkin
@rule:no-nonexhaustive-tag-switch @catalogue:3 @fix:auto @DL-62
Scenario: a `switch (r.kind)` over a result with four kinds (ok, failure, defect, aborted) is fixed the same way
  Given a function that switches on `r.kind` with one case per kind and no default
  When the rule runs
  Then it reports `nonExhaustiveSwitch` on the `switch`
  And applying the fix appends `default: return r satisfies never;`
```

```gherkin
@rule:no-nonexhaustive-tag-switch @catalogue:3 @fix:auto @DL-62
Scenario: a result switch where the defect and aborted kinds share one body is fixed after the grouped clause
  Given cases `defect` and `aborted` stacked on one body that returns
  When the rule runs
  Then it reports once and the fix appends the default after the last clause
```

```gherkin
@rule:no-nonexhaustive-tag-switch @catalogue:3 @fix:auto @DL-58
Scenario: the legacy `_tag` discriminant and an optional chain `e?.name` are still judged
  Given a switch on `e._tag` and a switch on `e?.name`, both without a default
  When the rule runs
  Then each is reported and fixed with the object `e`
```

```gherkin
@rule:no-nonexhaustive-tag-switch @catalogue:3 @fix:none @DL-62
Scenario: valid, a four-kind result switch with an exhaustive default is silent
  Given a switch on `r.kind` with four cases and `default: return r satisfies never;`
  Then the rule reports nothing
```

```gherkin
@rule:no-nonexhaustive-tag-switch @catalogue:3 @fix:none @DL-58
Scenario: valid, an exhaustive default written inside a block is accepted
  Given `default: { return e satisfies never; }` and `default: { throw new Error('x'); }` on a `name` switch
  Then the rule reports nothing
```

```gherkin
@rule:no-nonexhaustive-tag-switch @catalogue:3 @fix:none @DL-58
Scenario: a block default whose body is not exhaustive is reported without fix
  Given `default: { return undefined; }` on a `name` switch
  Then the rule reports `nonExhaustiveSwitch` and offers no fix
```

```gherkin
@rule:no-nonexhaustive-tag-switch @catalogue:3 @fix:none @DL-58
Scenario: exceptional, a computed key or a spread discriminant
  Given `switch (e[key])` with a variable key
  Then the rule reports nothing
  And given `switch ({ ...e }.name)` the rule reports without fix, because the object is not a plain reference
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noNonexhaustiveTagSwitchRule } from '../../src/rules/no-nonexhaustive-tag-switch.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
  {
    name: '[no-nonexhaustive-tag-switch] valid, a default ending in `satisfies never` or a throw is accepted',
    code: lines(
      "type Failure = { readonly _tag: 'A' } | { readonly _tag: 'B' };",
      'export function one(e: Failure): number {',
      '  switch (e._tag) {',
      "    case 'A':",
      '      return 1;',
      "    case 'B':",
      '      return 2;',
      '    default:',
      '      return e satisfies never;',
      '  }',
      '}',
      'export function two(e: Failure): void {',
      '  switch (e._tag) {',
      "    case 'A':",
      '      break;',
      "    case 'B':",
      '      break;',
      '    default:',
      '      e satisfies never;',
      '  }',
      '}',
      'export function three(e: Failure): number {',
      '  switch (e._tag) {',
      "    case 'A':",
      '      return 1;',
      '    default:',
      "      throw new Error('unexpected failure');",
      '  }',
      '}',
    ),
  },
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
  {
    name: '[no-nonexhaustive-tag-switch] valid, a switch on a key that is not listed, on `true` or on a plain identifier is not judged',
    code: lines(
      "declare const shape: { readonly type: 'circle' } | { readonly type: 'square' };",
      'declare const tag: string;',
      'declare const n: number;',
      'export function other(): number {',
      '  switch (shape.type) {',
      "    case 'circle':",
      '      return 1;',
      '  }',
      '  switch (tag) {',
      "    case 'a':",
      '      return 2;',
      '  }',
      '  switch (true) {',
      '    case n > 1:',
      '      return 3;',
      '  }',
      '  return 0;',
      '}',
    ),
  },
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10 @D-37
  {
    name: "[no-nonexhaustive-tag-switch] option `keys: ['status']` replaces the default list, so `_tag` and `kind` are no longer judged",
    code: lines(
      "type Failure = { readonly _tag: 'A' } | { readonly _tag: 'B' };",
      "type Outcome = { readonly kind: 'ok' } | { readonly kind: 'fail' };",
      'export function code(e: Failure, r: Outcome): number {',
      '  switch (e._tag) {',
      "    case 'A':",
      '      return 1;',
      '  }',
      '  switch (r.kind) {',
      "    case 'ok':",
      '      return 2;',
      '  }',
      '  return 0;',
      '}',
    ),
    options: [{ keys: ['status'] }],
  },

  // @DL-62
  {
    name: '[no-nonexhaustive-tag-switch] valid, a four-kind result switch with an exhaustive default is silent',
    code: lines(
      "type R = { readonly kind: 'ok' } | { readonly kind: 'failure' } | { readonly kind: 'defect' } | { readonly kind: 'aborted' };",
      'export function show(r: R): number {',
      '  switch (r.kind) {',
      "    case 'ok':",
      '      return 1;',
      "    case 'failure':",
      '      return 2;',
      "    case 'defect':",
      '      return 3;',
      "    case 'aborted':",
      '      return 4;',
      '    default:',
      '      return r satisfies never;',
      '  }',
      '}',
    ),
  },
  // @DL-58
  {
    name: '[no-nonexhaustive-tag-switch] valid, an exhaustive default written inside a block is accepted',
    code: lines(
      "type F = { readonly name: 'A' } | { readonly name: 'B' };",
      'export function one(e: F): number {',
      '  switch (e.name) {',
      "    case 'A':",
      '      return 1;',
      '    default: {',
      '      return e satisfies never;',
      '    }',
      '  }',
      '}',
      'export function two(e: F): number {',
      '  switch (e.name) {',
      "    case 'A':",
      '      return 1;',
      '    default: {',
      "      throw new Error('unexpected');",
      '    }',
      '  }',
      '}',
    ),
  },
  // @DL-58
  {
    name: '[no-nonexhaustive-tag-switch] exceptional, a computed key is not judged',
    code: lines(
      'declare const key: string;',
      'declare const e: { readonly name: string };',
      'export function run(): number {',
      '  switch (e[key]) {',
      "    case 'a':",
      '      return 1;',
      '  }',
      '  return 0;',
      '}',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10 @S-core-21 @D-29
  {
    name: '[no-nonexhaustive-tag-switch] a `switch (e._tag)` with two cases and no default gets `default: return e satisfies never;`',
    code: lines(
      "type NotFound = { readonly _tag: 'NotFound'; readonly id: string };",
      "type Gone = { readonly _tag: 'Gone'; readonly id: string };",
      'type Failure = NotFound | Gone;',
      '',
      'export function label(e: Failure): string {',
      '  switch (e._tag) {',
      "    case 'NotFound':",
      '      return `missing ${e.id}`;',
      "    case 'Gone':",
      '      return `gone ${e.id}`;',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 6, 3)],
    output: lines(
      "type NotFound = { readonly _tag: 'NotFound'; readonly id: string };",
      "type Gone = { readonly _tag: 'Gone'; readonly id: string };",
      'type Failure = NotFound | Gone;',
      '',
      'export function label(e: Failure): string {',
      '  switch (e._tag) {',
      "    case 'NotFound':",
      '      return `missing ${e.id}`;',
      "    case 'Gone':",
      '      return `gone ${e.id}`;',
      '    default:',
      '      return e satisfies never;',
      '  }',
      '}',
    ),
  },
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10 @S-core-26
  {
    name: '[no-nonexhaustive-tag-switch] a `switch (r.kind)` over a run result with no default is reported and fixed',
    code: lines(
      "type Done = { readonly kind: 'ok'; readonly value: number };",
      "type Broken = { readonly kind: 'fail'; readonly reason: string };",
      'export function show(r: Done | Broken): string {',
      '  switch (r.kind) {',
      "    case 'ok':",
      '      return String(r.value);',
      "    case 'fail':",
      '      return r.reason;',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 4, 3)],
    output: lines(
      "type Done = { readonly kind: 'ok'; readonly value: number };",
      "type Broken = { readonly kind: 'fail'; readonly reason: string };",
      'export function show(r: Done | Broken): string {',
      '  switch (r.kind) {',
      "    case 'ok':",
      '      return String(r.value);',
      "    case 'fail':",
      '      return r.reason;',
      '    default:',
      '      return r satisfies never;',
      '  }',
      '}',
    ),
  },
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10
  {
    name: '[no-nonexhaustive-tag-switch] clauses that end in `break` inside a class method: the new clause copies the indentation',
    code: lines(
      "type NotFound = { readonly _tag: 'NotFound'; readonly id: string };",
      "type Gone = { readonly _tag: 'Gone'; readonly id: string };",
      'type Failure = NotFound | Gone;',
      '',
      'export class Printer {',
      '  print(e: Failure): void {',
      '    switch (e._tag) {',
      "      case 'NotFound':",
      '        console.log(e.id);',
      '        break;',
      "      case 'Gone':",
      "        console.log('gone');",
      '        break;',
      '    }',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 7, 5)],
    output: lines(
      "type NotFound = { readonly _tag: 'NotFound'; readonly id: string };",
      "type Gone = { readonly _tag: 'Gone'; readonly id: string };",
      'type Failure = NotFound | Gone;',
      '',
      'export class Printer {',
      '  print(e: Failure): void {',
      '    switch (e._tag) {',
      "      case 'NotFound':",
      '        console.log(e.id);',
      '        break;',
      "      case 'Gone':",
      "        console.log('gone');",
      '        break;',
      '      default:',
      '        return e satisfies never;',
      '    }',
      '  }',
      '}',
    ),
  },
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10
  {
    name: "[no-nonexhaustive-tag-switch] a bracket discriminant `e['_tag']` on a member chain is fixed with the object chain",
    code: lines(
      "type Failure = { readonly _tag: 'A' } | { readonly _tag: 'B' };",
      'declare const box: { readonly failure: Failure };',
      'export function pick(): number {',
      "  switch (box.failure['_tag']) {",
      "    case 'A':",
      '      return 1;',
      "    case 'B':",
      '      return 2;',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 4, 3)],
    output: lines(
      "type Failure = { readonly _tag: 'A' } | { readonly _tag: 'B' };",
      'declare const box: { readonly failure: Failure };',
      'export function pick(): number {',
      "  switch (box.failure['_tag']) {",
      "    case 'A':",
      '      return 1;',
      "    case 'B':",
      '      return 2;',
      '    default:',
      '      return box.failure satisfies never;',
      '  }',
      '}',
    ),
  },
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
  {
    name: '[no-nonexhaustive-tag-switch] a default that neither throws nor ends in `satisfies never` is reported, never rewritten',
    code: lines(
      "export function code(e: { readonly _tag: 'A' } | { readonly _tag: 'B' }): number | undefined {",
      '  switch (e._tag) {',
      "    case 'A':",
      '      return 1;',
      '    default:',
      '      return undefined;',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 2, 3)],
    output: null,
  },
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
  {
    name: '[no-nonexhaustive-tag-switch] a default that only breaks, or calls a helper, is reported without fix',
    code: lines(
      'declare function assertNever(value: never): never;',
      "export function first(e: { readonly kind: 'a' } | { readonly kind: 'b' }): void {",
      '  switch (e.kind) {',
      "    case 'a':",
      '      break;',
      '    default:',
      '      break;',
      '  }',
      '}',
      "export function second(e: { readonly kind: 'a' } | { readonly kind: 'b' }): void {",
      '  switch (e.kind) {',
      "    case 'a':",
      '      break;',
      '    default:',
      '      assertNever(e as never);',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 3, 3), reportAt('nonExhaustiveSwitch', 11, 3)],
    output: null,
  },
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
  {
    name: '[no-nonexhaustive-tag-switch] a switch at module top level is reported without fix',
    code: lines(
      "type Failure = { readonly _tag: 'A' } | { readonly _tag: 'B' };",
      'declare const e: Failure;',
      'switch (e._tag) {',
      "  case 'A':",
      "    console.log('a');",
      '    break;',
      "  case 'B':",
      "    console.log('b');",
      '    break;',
      '}',
      'export {};',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 3, 1)],
    output: null,
  },
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
  {
    name: '[no-nonexhaustive-tag-switch] a last clause that falls through is reported without fix',
    code: lines(
      "type Failure = { readonly _tag: 'A' } | { readonly _tag: 'B' };",
      'export function run(e: Failure): void {',
      '  switch (e._tag) {',
      "    case 'A':",
      "      console.log('a');",
      '      break;',
      "    case 'B':",
      "      console.log('b');",
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 3, 3)],
    output: null,
  },
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:none @QG-10
  {
    name: '[no-nonexhaustive-tag-switch] a discriminant whose object is a call is reported without fix',
    code: lines(
      "declare function load(): { readonly _tag: 'A' } | { readonly _tag: 'B' };",
      'export function run(): number {',
      '  switch (load()._tag) {',
      "    case 'A':",
      '      return 1;',
      "    case 'B':",
      '      return 2;',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 3, 3)],
    output: null,
  },
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10 @D-37
  {
    name: "[no-nonexhaustive-tag-switch] option `keys: ['status']` makes `switch (r.status)` reportable",
    code: lines(
      "type Reply = { readonly status: 'up' } | { readonly status: 'down' };",
      'export function code(r: Reply): number {',
      '  switch (r.status) {',
      "    case 'up':",
      '      return 1;',
      "    case 'down':",
      '      return 0;',
      '  }',
      '}',
    ),
    options: [{ keys: ['status'] }],
    errors: [reportAt('nonExhaustiveSwitch', 3, 3)],
    output: lines(
      "type Reply = { readonly status: 'up' } | { readonly status: 'down' };",
      'export function code(r: Reply): number {',
      '  switch (r.status) {',
      "    case 'up':",
      '      return 1;',
      "    case 'down':",
      '      return 0;',
      '    default:',
      '      return r satisfies never;',
      '  }',
      '}',
    ),
  },
  // @rule:no-nonexhaustive-tag-switch @phase3 @catalogue:3 @fix:auto @QG-10
  {
    name: '[no-nonexhaustive-tag-switch] same output in all hosts',
    code: lines(
      "export function weight(e: { readonly _tag: 'S' } | { readonly _tag: 'M' } | { readonly _tag: 'L' }): number {",
      '  switch (e._tag) {',
      "    case 'S':",
      '      return 1;',
      "    case 'M':",
      '      return 2;',
      "    case 'L':",
      '      return 3;',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 2, 3)],
    output: lines(
      "export function weight(e: { readonly _tag: 'S' } | { readonly _tag: 'M' } | { readonly _tag: 'L' }): number {",
      '  switch (e._tag) {',
      "    case 'S':",
      '      return 1;',
      "    case 'M':",
      '      return 2;',
      "    case 'L':",
      '      return 3;',
      '    default:',
      '      return e satisfies never;',
      '  }',
      '}',
    ),
  },
  {
    name: '[no-nonexhaustive-tag-switch] [DL-58] a `switch (e.name)` over a failure union gets `default: return e satisfies never;`',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}",
      "class Gone extends NamedError('Gone')<{ readonly id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      '  switch (e.name) {',
      "    case 'NotFound':",
      '      return e.id;',
      "    case 'Gone':",
      "      return 'gone';",
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 5, 3)],
    output: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}",
      "class Gone extends NamedError('Gone')<{ readonly id: string }> {}",
      'export function label(e: NotFound | Gone): string {',
      '  switch (e.name) {',
      "    case 'NotFound':",
      '      return e.id;',
      "    case 'Gone':",
      "      return 'gone';",
      '    default:',
      '      return e satisfies never;',
      '  }',
      '}',
    ),
  },
  {
    name: '[no-nonexhaustive-tag-switch] [DL-62] a `switch (r.kind)` over a result with four kinds is fixed',
    code: lines(
      "type R = { readonly kind: 'ok' } | { readonly kind: 'failure' } | { readonly kind: 'defect' } | { readonly kind: 'aborted' };",
      'export function show(r: R): number {',
      '  switch (r.kind) {',
      "    case 'ok':",
      '      return 1;',
      "    case 'failure':",
      '      return 2;',
      "    case 'defect':",
      '      return 3;',
      "    case 'aborted':",
      '      return 4;',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 3, 3)],
    output: lines(
      "type R = { readonly kind: 'ok' } | { readonly kind: 'failure' } | { readonly kind: 'defect' } | { readonly kind: 'aborted' };",
      'export function show(r: R): number {',
      '  switch (r.kind) {',
      "    case 'ok':",
      '      return 1;',
      "    case 'failure':",
      '      return 2;',
      "    case 'defect':",
      '      return 3;',
      "    case 'aborted':",
      '      return 4;',
      '    default:',
      '      return r satisfies never;',
      '  }',
      '}',
    ),
  },
  {
    name: '[no-nonexhaustive-tag-switch] [DL-62] a result switch where defect and aborted share one body is fixed after the grouped clause',
    code: lines(
      "type R = { readonly kind: 'ok' } | { readonly kind: 'failure' } | { readonly kind: 'defect' } | { readonly kind: 'aborted' };",
      'export function show(r: R): number {',
      '  switch (r.kind) {',
      "    case 'ok':",
      '      return 1;',
      "    case 'failure':",
      '      return 2;',
      "    case 'defect':",
      "    case 'aborted':",
      '      return 3;',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 3, 3)],
    output: lines(
      "type R = { readonly kind: 'ok' } | { readonly kind: 'failure' } | { readonly kind: 'defect' } | { readonly kind: 'aborted' };",
      'export function show(r: R): number {',
      '  switch (r.kind) {',
      "    case 'ok':",
      '      return 1;',
      "    case 'failure':",
      '      return 2;',
      "    case 'defect':",
      "    case 'aborted':",
      '      return 3;',
      '    default:',
      '      return r satisfies never;',
      '  }',
      '}',
    ),
  },
  {
    name: '[no-nonexhaustive-tag-switch] [DL-58] the legacy `_tag` discriminant is still reported and fixed',
    code: lines(
      "export function a(e: { readonly _tag: 'A' } | { readonly _tag: 'B' }): number {",
      '  switch (e._tag) {',
      "    case 'A':",
      '      return 1;',
      "    case 'B':",
      '      return 2;',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 2, 3)],
    output: lines(
      "export function a(e: { readonly _tag: 'A' } | { readonly _tag: 'B' }): number {",
      '  switch (e._tag) {',
      "    case 'A':",
      '      return 1;',
      "    case 'B':",
      '      return 2;',
      '    default:',
      '      return e satisfies never;',
      '  }',
      '}',
    ),
  },
  {
    name: '[no-nonexhaustive-tag-switch] [DL-58] an optional chain `e?.name` is judged and fixed with the object',
    code: lines(
      "type F = { readonly name: 'A' } | { readonly name: 'B' };",
      'export function a(e: F | undefined): number {',
      '  switch (e?.name) {',
      "    case 'A':",
      '      return 1;',
      "    case 'B':",
      '      return 2;',
      '  }',
      '  return 0;',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 3, 3)],
    output: lines(
      "type F = { readonly name: 'A' } | { readonly name: 'B' };",
      'export function a(e: F | undefined): number {',
      '  switch (e?.name) {',
      "    case 'A':",
      '      return 1;',
      "    case 'B':",
      '      return 2;',
      '    default:',
      '      return e satisfies never;',
      '  }',
      '  return 0;',
      '}',
    ),
  },
  {
    name: '[no-nonexhaustive-tag-switch] [DL-58] a block default whose body is not exhaustive is reported without fix',
    code: lines(
      "type F = { readonly name: 'A' } | { readonly name: 'B' };",
      'export function a(e: F): undefined | number {',
      '  switch (e.name) {',
      "    case 'A':",
      '      return 1;',
      '    default: {',
      '      return undefined;',
      '    }',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 3, 3)],
  },
  {
    name: '[no-nonexhaustive-tag-switch] [DL-58] exceptional, a spread discriminant object is reported without fix',
    code: lines(
      "declare const e: { readonly name: 'A' | 'B' };",
      'export function a(): number {',
      '  switch ({ ...e }.name) {',
      "    case 'A':",
      '      return 1;',
      "    case 'B':",
      '      return 2;',
      '  }',
      '}',
    ),
    errors: [reportAt('nonExhaustiveSwitch', 3, 3)],
  },
];

runRuleCases(
  'no-nonexhaustive-tag-switch',
  noNonexhaustiveTagSwitchRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-nonexhaustive-tag-switch options', () => {
  it('[no-nonexhaustive-tag-switch] the option schema accepts a string list', () => {
    expect(acceptsOptions('no-nonexhaustive-tag-switch', noNonexhaustiveTagSwitchRule, [{}])).toBe(
      true,
    );
    expect(
      acceptsOptions('no-nonexhaustive-tag-switch', noNonexhaustiveTagSwitchRule, [
        { keys: ['_tag', 'kind', 'status'] },
      ]),
    ).toBe(true);
  });
  it('[no-nonexhaustive-tag-switch] the option schema rejects anything else', () => {
    expect(
      acceptsOptions('no-nonexhaustive-tag-switch', noNonexhaustiveTagSwitchRule, [
        { keys: 'status' },
      ]),
    ).toBe(false);
    expect(
      acceptsOptions('no-nonexhaustive-tag-switch', noNonexhaustiveTagSwitchRule, [{ keys: [1] }]),
    ).toBe(false);
    expect(
      acceptsOptions('no-nonexhaustive-tag-switch', noNonexhaustiveTagSwitchRule, [
        { unknown: true },
      ]),
    ).toBe(false);
  });
});
