/*
# Feature: name-your-ops (packages/lint, src/rules/name-your-ops.ts)

Task T-938 (lint backlog batch C, REPLAN-lint-backlog-2026-11-30). Catalogue row #42 `name-your-ops` (QG-02, DL-20, DL-50, DV-37, PT-22), severity error (DL-50 requires the name; the plan said warn, open question ⚑ LB-04), needs syntax, fix suggestion, engine L1, preset R. Rule name in configs: `@better-effect/name-your-ops`. Unit tests are generated from this BDD description.

Traces and stack frames show the name of an op (QG-02). DL-50 decides that ops are named at definition: `op<Spec>('name')(...)`. Core `op<Spec>()` takes no argument today, so by default the rule accepts the other naming that works now: a named body function (`async function loadUser(ctx) {...}`). With the option `requireNameArgument` it demands the factory argument, for the day core takes it.

Rule contract:
- Message `unnamedOp` (report): "An op has no name, so traces and stack frames show an anonymous function. Fix: pass a name (`op('chargeCard')(...)`) or use a named function as the body."
- Message `nameFromBinding` (suggestion): "The constant that holds the op already has a good name. Fix: use `{{name}}` as the name of the op."
- Options: `requireNameArgument: boolean` (default `DEFAULT_REQUIRE_NAME_ARGUMENT = false`). Schema: an object with the optional boolean `requireNameArgument`, no other properties.
- An op build is `op(...)(body)` with `op` imported from `@better-effect/core` (alias aware); the factory call is `op(...)` or `op<Spec>(...)`. Airlock builds (`airlock(...)(...)`) are not judged here.
- Named (default mode): the body is a named function expression (`async function load(ctx) {...}`), or the factory call has a first argument (a string literal, a template without substitutions, or any other expression: a computed name is trusted, so no false positive without types). Unnamed: the body is an arrow function or an anonymous function expression and the factory call has no argument. The body given as an identifier or any other expression is not judged.
- Named (mode `requireNameArgument: true`): the factory call has a first argument. A named body function does not count in this mode.
- Reported on the factory call (`op()` or `op<Spec>()`), covering its text from `op`.
- Suggestion `nameFromBinding`, only when the build is the initialiser of a `const <name> =` declaration (also `export const`):
  - default mode, body is an arrow function with a block body or an anonymous function expression: the body is rewritten to a named function expression with the binding name, keeping `async`, the type parameters, the parameters with their annotations and the return type annotation (`async (ctx) => {...}` becomes `async function load(ctx) {...}`; `async ctx => {...}` gets parentheses);
  - default mode, expression-bodied arrow: no suggestion (the body would need a `return`);
  - mode `requireNameArgument: true`: the string `'<name>'` is inserted into the empty parentheses of the factory call (kit `emptyParens`), whatever the body is;
  - no suggestion when the body uses `this` or `arguments` or mentions the binding name inside itself (the rewrite would change what they mean), when the factory call already has arguments, or when the op is not the initialiser of a `const`.
- No autofix. Same diagnostics and positions in oxlint, ESLint 10 and rslint; no type information.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the suggested output when a suggestion applies). Positions are 1-based line:column of the reported node; `covering "text"` names the text the node starts with.

Background:
```gherkin
Background:
  Given the rule `@better-effect/name-your-ops` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the option `requireNameArgument` is false unless a scenario sets it
  And the host is any of oxlint, ESLint 10 or rslint
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50 @DV-37
Scenario: an arrow body bound to a constant is reported with a suggestion that names the function
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 2:21 covering "op()"
  And it offers suggestion `nameFromBinding` and no autofix
  And applying the suggestion gives the second block
```
```ts
import { op } from '@better-effect/core';
export const load = op()(async (ctx) => {
  return ctx.deps;
});
```
```ts
import { op } from '@better-effect/core';
export const load = op()(async function load(ctx) {
  return ctx.deps;
});
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
Scenario: a spec type argument, annotations and an unparenthesised parameter survive the rewrite
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 3:16 covering "op<Spec>()"
  And applying suggestion `nameFromBinding` gives the second block
```
```ts
import { op } from '@better-effect/core';
type Spec = { deps: { id: string } };
const readId = op<Spec>()(async (ctx: { deps: { id: string } }): Promise<string> => {
  return ctx.deps.id;
});
export { readId };
```
```ts
import { op } from '@better-effect/core';
type Spec = { deps: { id: string } };
const readId = op<Spec>()(async function readId(ctx: { deps: { id: string } }): Promise<string> {
  return ctx.deps.id;
});
export { readId };
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
Scenario: an unparenthesised arrow parameter gets parentheses
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 2:14 covering "op()"
  And applying suggestion `nameFromBinding` gives the second block
```
```ts
import { op } from '@better-effect/core';
const ping = op()(async ctx => {
  return ctx;
});
export { ping };
```
```ts
import { op } from '@better-effect/core';
const ping = op()(async function ping(ctx) {
  return ctx;
});
export { ping };
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
Scenario: an anonymous function expression body gets the binding name
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 2:22 covering "op()"
  And applying suggestion `nameFromBinding` gives the second block
```
```ts
import { op } from '@better-effect/core';
export const stamp = op()(async function (ctx) {
  return ctx;
});
```
```ts
import { op } from '@better-effect/core';
export const stamp = op()(async function stamp(ctx) {
  return ctx;
});
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: valid, a named body function names the op
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
export const load = op()(async function load(ctx) {
  return ctx.deps;
});
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: valid, a name argument names the op, also when the body is an arrow
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
const dynamic = 'queue';
export const a = op('chargeCard')(async () => 1);
export const b = op(`audit`)(async () => 2);
export const c = op(dynamic)(async () => 3);
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: an expression-bodied arrow is reported without a suggestion
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 2:20 covering "op()"
  And no suggestion is offered, because the body would need a `return`
```
```ts
import { op } from '@better-effect/core';
export const one = op()(async () => 1);
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: a body that uses `this` is reported without a suggestion
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 3:17 covering "op()"
  And no suggestion is offered, because a named function would change what `this` means
```
```ts
import { op } from '@better-effect/core';
export function build(this: { id: number }) {
  const inner = op()(async () => {
    return this.id;
  });
  return inner;
}
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: a body that mentions its own binding name is reported without a suggestion
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 2:15 covering "op()"
  And no suggestion is offered, because the new function name would shadow the constant inside the body
```
```ts
import { op } from '@better-effect/core';
const again = op()(async ({ use }) => {
  return use(again);
});
export { again };
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: an op that is not bound to a constant is reported without a suggestion
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 3:27 covering "op()"
  And it reports `unnamedOp` at 4:16 covering "op()"
  And no suggestion is offered for either
```
```ts
import { op, run } from '@better-effect/core';
declare const deps: object;
export const result = run(op()(async () => 1), deps);
export default op()(async () => 2);
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50 @DV-37
Scenario: option `requireNameArgument` reports a named body function and suggests the name argument
  Given the option `requireNameArgument: true` and the source below
  When the rule runs
  Then it reports `unnamedOp` at 2:21 covering "op()"
  And it offers suggestion `nameFromBinding`
  And applying the suggestion gives the second block
```
```ts
import { op } from '@better-effect/core';
export const load = op()(async function load(ctx) {
  return ctx.deps;
});
```
```ts
import { op } from '@better-effect/core';
export const load = op('load')(async function load(ctx) {
  return ctx.deps;
});
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
Scenario: option `requireNameArgument` also names an arrow body through the argument, with a spec type argument
  Given the option `requireNameArgument: true` and the source below
  When the rule runs
  Then it reports `unnamedOp` at 3:14 covering "op<Spec>()"
  And applying suggestion `nameFromBinding` gives the second block, the body is not rewritten
```
```ts
import { op } from '@better-effect/core';
type Spec = { deps: { id: string } };
const sync = op<Spec>()(async (ctx) => {
  return ctx.deps.id;
});
export { sync };
```
```ts
import { op } from '@better-effect/core';
type Spec = { deps: { id: string } };
const sync = op<Spec>('sync')(async (ctx) => {
  return ctx.deps.id;
});
export { sync };
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: option `requireNameArgument` accepts a name argument and reports an unbound op without a suggestion
  Given the option `requireNameArgument: true` and the source below
  When the rule runs
  Then it reports `unnamedOp` at 3:24 covering "op()"
  And it does not report `named`
  And no suggestion is offered
```
```ts
import { op, run } from '@better-effect/core';
export const named = op('named')(async () => 1);
export const out = run(op()(async function inline() { return 2; }), {});
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: valid, bodies that are not functions and builds of other packages are not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
import { op as other } from 'some-other-lib';
declare const body: () => Promise<number>;
export const fromRef = op()(body);
export const foreign = other()(async () => 1);
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: invalid option values are rejected by the schema
  Given the option objects `{ requireNameArgument: 'yes' }` and `{ other: true }`
  Then each is rejected, and `{ requireNameArgument: true }` and no option are accepted
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `unnamedOp` at 2:23 covering "op()" with the same message text
  And every host offers suggestion `nameFromBinding` with the same output
```
```ts
import { op } from '@better-effect/core';
export const refund = op()(async (ctx) => {
  return ctx.deps;
});
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { nameYourOpsRule } from '../../src/rules/name-your-ops.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] valid, a named body function names the op',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const load = op()(async function load(ctx) {',
      '  return ctx.deps;',
      '});',
    ),
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] valid, a name argument names the op, also when the body is an arrow',
    code: lines(
      "import { op } from '@better-effect/core';",
      "const dynamic = 'queue';",
      "export const a = op('chargeCard')(async () => 1);",
      'export const b = op(`audit`)(async () => 2);',
      'export const c = op(dynamic)(async () => 3);',
    ),
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] valid, bodies that are not functions and builds of other packages are not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { op as other } from 'some-other-lib';",
      'declare const body: () => Promise<number>;',
      'export const fromRef = op()(body);',
      'export const foreign = other()(async () => 1);',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50 @DV-37
  {
    name: '[name-your-ops] an arrow body bound to a constant is reported with a suggestion that names the function',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const load = op()(async (ctx) => {',
      '  return ctx.deps;',
      '});',
    ),
    errors: [
      suggest(reportAt('unnamedOp', 2, 21), [
        {
          messageId: 'nameFromBinding',
          output: lines(
            "import { op } from '@better-effect/core';",
            'export const load = op()(async function load(ctx) {',
            '  return ctx.deps;',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] a spec type argument, annotations and an unparenthesised parameter survive the rewrite',
    code: lines(
      "import { op } from '@better-effect/core';",
      'type Spec = { deps: { id: string } };',
      'const readId = op<Spec>()(async (ctx: { deps: { id: string } }): Promise<string> => {',
      '  return ctx.deps.id;',
      '});',
      'export { readId };',
    ),
    errors: [
      suggest(reportAt('unnamedOp', 3, 16), [
        {
          messageId: 'nameFromBinding',
          output: lines(
            "import { op } from '@better-effect/core';",
            'type Spec = { deps: { id: string } };',
            'const readId = op<Spec>()(async function readId(ctx: { deps: { id: string } }): Promise<string> {',
            '  return ctx.deps.id;',
            '});',
            'export { readId };',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] an unparenthesised arrow parameter gets parentheses',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const ping = op()(async ctx => {',
      '  return ctx;',
      '});',
      'export { ping };',
    ),
    errors: [
      suggest(reportAt('unnamedOp', 2, 14), [
        {
          messageId: 'nameFromBinding',
          output: lines(
            "import { op } from '@better-effect/core';",
            'const ping = op()(async function ping(ctx) {',
            '  return ctx;',
            '});',
            'export { ping };',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] an anonymous function expression body gets the binding name',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const stamp = op()(async function (ctx) {',
      '  return ctx;',
      '});',
    ),
    errors: [
      suggest(reportAt('unnamedOp', 2, 22), [
        {
          messageId: 'nameFromBinding',
          output: lines(
            "import { op } from '@better-effect/core';",
            'export const stamp = op()(async function stamp(ctx) {',
            '  return ctx;',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] an expression-bodied arrow is reported without a suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const one = op()(async () => 1);',
    ),
    errors: [suggest(reportAt('unnamedOp', 2, 20), [])],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] a body that uses this is reported without a suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export function build(this: { id: number }) {',
      '  const inner = op()(async () => {',
      '    return this.id;',
      '  });',
      '  return inner;',
      '}',
    ),
    errors: [suggest(reportAt('unnamedOp', 3, 17), [])],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] a body that mentions its own binding name is reported without a suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const again = op()(async ({ use }) => {',
      '  return use(again);',
      '});',
      'export { again };',
    ),
    errors: [suggest(reportAt('unnamedOp', 2, 15), [])],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] an op that is not bound to a constant is reported without a suggestion',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare const deps: object;',
      'export const result = run(op()(async () => 1), deps);',
      'export default op()(async () => 2);',
    ),
    errors: [suggest(reportAt('unnamedOp', 3, 27), []), suggest(reportAt('unnamedOp', 4, 16), [])],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50 @DV-37
  {
    name: '[name-your-ops] option requireNameArgument reports a named body function and suggests the name argument',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const load = op()(async function load(ctx) {',
      '  return ctx.deps;',
      '});',
    ),
    options: [{ requireNameArgument: true }],
    errors: [
      suggest(reportAt('unnamedOp', 2, 21), [
        {
          messageId: 'nameFromBinding',
          output: lines(
            "import { op } from '@better-effect/core';",
            "export const load = op('load')(async function load(ctx) {",
            '  return ctx.deps;',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] option requireNameArgument also names an arrow body through the argument, with a spec type argument',
    code: lines(
      "import { op } from '@better-effect/core';",
      'type Spec = { deps: { id: string } };',
      'const sync = op<Spec>()(async (ctx) => {',
      '  return ctx.deps.id;',
      '});',
      'export { sync };',
    ),
    options: [{ requireNameArgument: true }],
    errors: [
      suggest(reportAt('unnamedOp', 3, 14), [
        {
          messageId: 'nameFromBinding',
          output: lines(
            "import { op } from '@better-effect/core';",
            'type Spec = { deps: { id: string } };',
            "const sync = op<Spec>('sync')(async (ctx) => {",
            '  return ctx.deps.id;',
            '});',
            'export { sync };',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] option requireNameArgument accepts a name argument and reports an unbound op without a suggestion',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      "export const named = op('named')(async () => 1);",
      'export const out = run(op()(async function inline() { return 2; }), {});',
    ),
    options: [{ requireNameArgument: true }],
    errors: [suggest(reportAt('unnamedOp', 3, 24), [])],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] same output in all hosts',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const refund = op()(async (ctx) => {',
      '  return ctx.deps;',
      '});',
    ),
    errors: [
      suggest(reportAt('unnamedOp', 2, 23), [
        {
          messageId: 'nameFromBinding',
          output: lines(
            "import { op } from '@better-effect/core';",
            'export const refund = op()(async function refund(ctx) {',
            '  return ctx.deps;',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
];

runRuleCases('name-your-ops', nameYourOpsRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('name-your-ops options', () => {
  it('[name-your-ops] accepts no option and a boolean requireNameArgument', () => {
    expect(acceptsOptions('name-your-ops', nameYourOpsRule, [])).toBe(true);
    expect(acceptsOptions('name-your-ops', nameYourOpsRule, [{ requireNameArgument: true }])).toBe(
      true,
    );
  });
  it('[name-your-ops] rejects a string value and an unknown property', () => {
    expect(acceptsOptions('name-your-ops', nameYourOpsRule, [{ requireNameArgument: 'yes' }])).toBe(
      false,
    );
    expect(acceptsOptions('name-your-ops', nameYourOpsRule, [{ other: true }])).toBe(false);
  });
});
