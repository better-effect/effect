/*
# Feature: name-your-ops (packages/lint, src/rules/name-your-ops.ts)

Task T-1130 (H7 re-plan, wave 10; builds on T-938). Catalogue row #42 `name-your-ops` (QG-02, DL-20, DL-50, SP-15, CK-13, DV-37, PT-22), severity error, needs syntax, fix suggestion, engine L1, preset R. Rule name in configs: `@better-effect/name-your-ops`. Unit tests are generated from this BDD description.

Traces and stack frames show the name of an op (QG-02). DL-50 decides that an op is named at its definition by the factory argument: `op<Spec>('name')(...)`. Core now rejects `op()` without a name at compile time (T-1105) and the migration fixers write `op<Spec>('name')` (T-1163), so the rule demands the argument always. A named body function is no longer enough. The rule still matters where the compiler does not look: plain JavaScript files, `// @ts-ignore`d code, and names that type-check but say nothing (an empty string, a template, a computed value). The option `requireNameArgument` is removed (EA-02, nothing to keep for): the schema accepts no option.

Rule contract:
- Message `unnamedOp` (report): the catalogue text of row #42 ("An op is defined without a name, so its span, its stack frame and `liveOps` cannot say which op it is. Fix: name it where it is defined, `op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) => ...)`; ...").
- Message `nameFromBinding` (suggestion): "The constant that holds the op already has a good name. Fix: use `{{name}}` as the name of the op."
- An op build is `op(...)(body)` with `op` imported from `@better-effect/core` (alias aware); the factory call is `op(...)` or `op<Spec>(...)`. Builds of other packages and `airlock(...)(...)` are not judged.
- Named: the first factory argument is a string literal that holds at least one character other than whitespace. Everything else is unnamed: no argument, `''` or a blank string, a template literal (also one without substitutions), an identifier, a call or any other expression. The body is never looked at: a named body function, an arrow, an identifier all need the argument.
- Reported on the factory call (`op()` or `op<Spec>()`), covering its text from `op`.
- Suggestion `nameFromBinding` (never an autofix), the text `'<name>'` goes into the empty parentheses of the factory call, or replaces an empty or blank string literal argument. `<name>` is the name of the body function when the body is a named function expression (it moves into the argument and wins over the binding), else the name of the `const <name> =` declaration that holds the build (also `export const`). The body is never rewritten, so `this`, `arguments` or a mention of the binding name inside the body do not matter.
- No suggestion when there is no such name (not the initialiser of a `const`, and no named body function), or when the argument is a template, an identifier or another expression (the author wrote a name on purpose; the fix is theirs).
- Duplicate names inside a file and names that do not follow the SP-15 order are not judged here (two ops may share a name on purpose; the order is the fixers' job).
- Same diagnostics and positions in oxlint, ESLint 10 and rslint; no type information.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the suggested output when a suggestion applies). Positions are 1-based line:column of the reported node; `covering "text"` names the text the node starts with.

Background:
```gherkin
Background:
  Given the rule `@better-effect/name-your-ops` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the rule takes no option
  And the host is any of oxlint, ESLint 10 or rslint
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: valid, a literal name argument names the op, whatever the body is
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
export const a = op('chargeCard')(async () => 1);
export const b = op<{ deps: object }>('audit')(async function audit() {
  return 2;
});
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: valid, builds of other packages are not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op as other } from 'some-other-lib';
export const foreign = other()(async () => 1);
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50 @DV-37
Scenario: an op without a name argument bound to a constant is reported and the binding name is suggested
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 2:21 covering "op()"
  And it offers suggestion `nameFromBinding` and no autofix
  And applying the suggestion gives the second block, the body is not touched
```
```ts
import { op } from '@better-effect/core';
export const load = op()(async (ctx) => {
  return ctx.deps;
});
```
```ts
import { op } from '@better-effect/core';
export const load = op('load')(async (ctx) => {
  return ctx.deps;
});
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
Scenario: a spec type argument stays when the name is inserted
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 3:16 covering "op<Spec>()"
  And applying suggestion `nameFromBinding` gives `op<Spec>('readId')`
```
```ts
import { op } from '@better-effect/core';
type Spec = { deps: { id: string } };
const readId = op<Spec>()(async (ctx: { deps: { id: string } }): Promise<string> => {
  return ctx.deps.id;
});
export { readId };
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
Scenario: a named body function alone no longer names the op, its name moves into the argument
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 2:21 covering "op()" and at 5:16 covering "op()"
  And the suggestion of the first is `op('load')`
  And the suggestion of the second is `op('charge')`, the function name wins over the binding and no constant is needed
```
```ts
import { op } from '@better-effect/core';
export const load = op()(async function load(ctx) {
  return ctx.deps;
});
export default op()(async function charge() {
  return 1;
});
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
Scenario: an anonymous function expression and an expression-bodied arrow get the binding name
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 2:22 covering "op()" and at 5:20 covering "op()"
  And the suggestions insert `'stamp'` and `'one'`
```
```ts
import { op } from '@better-effect/core';
export const stamp = op()(async function (ctx) {
  return ctx;
});
export const one = op()(async () => 1);
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
Scenario: a body that uses `this` or its own binding name still gets the suggestion, the body is not rewritten
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 3:17 covering "op()" and at 8:15 covering "op()"
  And the suggestions insert `'inner'` and `'again'`
```
```ts
import { op } from '@better-effect/core';
export function build(this: { id: number }) {
  const inner = op()(async () => {
    return this.id;
  });
  return inner;
}
const again = op()(async ({ use }) => {
  return use(again);
});
export { again };
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: an op that is not bound to a constant and has no named body function is reported without a suggestion
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 3:27 covering "op()" and at 4:16 covering "op()"
  And no suggestion is offered for either
```
```ts
import { op, run } from '@better-effect/core';
declare const deps: object;
export const result = run(op()(async () => 1), deps);
export default op()(async () => 2);
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
Scenario: a body given as an identifier is judged too, the argument is needed
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 3:24 covering "op()"
  And applying suggestion `nameFromBinding` gives `op('fromRef')(body)`
```
```ts
import { op } from '@better-effect/core';
declare const body: () => Promise<number>;
export const fromRef = op()(body);
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
Scenario: an empty or blank string is no name, the suggestion replaces it with the binding name
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 2:22 covering "op('')" and at 3:23 covering "op('  ')"
  And the suggestions give `op('blank')` and `op('spaced')`
```
```ts
import { op } from '@better-effect/core';
export const blank = op('')(async () => 1);
export const spaced = op('  ')(async () => 2);
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
Scenario: a template, an identifier or a call as name is reported without a suggestion
  Given the source below
  When the rule runs
  Then it reports `unnamedOp` at 3:18, 4:18, 5:18 and 6:18, each covering the factory call
  And no suggestion is offered, the author wrote a name on purpose and a literal is what the rule needs
```
```ts
import { op } from '@better-effect/core';
declare const dynamic: string;
export const a = op(`audit`)(async () => 1);
export const b = op(dynamic)(async () => 2);
export const c = op(`x${dynamic}`)(async () => 3);
export const d = op(String(dynamic))(async () => 4);
```

```gherkin
@rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50 @EA-02
Scenario: the option `requireNameArgument` is gone, the rule takes no option
  Given the option objects `{ requireNameArgument: true }`, `{ requireNameArgument: 'yes' }` and `{ other: true }`
  Then each is rejected, and no option is accepted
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

const IMPORT = "import { op } from '@better-effect/core';";

const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const naming = (output: string): readonly ExpectedSuggestion[] => [
  { messageId: 'nameFromBinding', output },
];

const valid: ValidCase[] = [
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] valid, a literal name argument names the op, whatever the body is',
    code: lines(
      IMPORT,
      "export const a = op('chargeCard')(async () => 1);",
      "export const b = op<{ deps: object }>('audit')(async function audit() {",
      '  return 2;',
      '});',
    ),
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] valid, builds of other packages are not judged',
    code: lines(
      "import { op as other } from 'some-other-lib';",
      'export const foreign = other()(async () => 1);',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50 @DV-37
  {
    name: '[name-your-ops] an op without a name argument bound to a constant is reported and the binding name is suggested',
    code: lines(IMPORT, 'export const load = op()(async (ctx) => {', '  return ctx.deps;', '});'),
    errors: [
      suggest(
        reportAt('unnamedOp', 2, 21),
        naming(
          lines(
            IMPORT,
            "export const load = op('load')(async (ctx) => {",
            '  return ctx.deps;',
            '});',
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] a spec type argument stays when the name is inserted',
    code: lines(
      IMPORT,
      'type Spec = { deps: { id: string } };',
      'const readId = op<Spec>()(async (ctx: { deps: { id: string } }): Promise<string> => {',
      '  return ctx.deps.id;',
      '});',
      'export { readId };',
    ),
    errors: [
      suggest(
        reportAt('unnamedOp', 3, 16),
        naming(
          lines(
            IMPORT,
            'type Spec = { deps: { id: string } };',
            "const readId = op<Spec>('readId')(async (ctx: { deps: { id: string } }): Promise<string> => {",
            '  return ctx.deps.id;',
            '});',
            'export { readId };',
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] a named body function alone no longer names the op, its name moves into the argument',
    code: lines(
      IMPORT,
      'export const load = op()(async function load(ctx) {',
      '  return ctx.deps;',
      '});',
      'export default op()(async function charge() {',
      '  return 1;',
      '});',
    ),
    errors: [
      suggest(
        reportAt('unnamedOp', 2, 21),
        naming(
          lines(
            IMPORT,
            "export const load = op('load')(async function load(ctx) {",
            '  return ctx.deps;',
            '});',
            'export default op()(async function charge() {',
            '  return 1;',
            '});',
          ),
        ),
      ),
      suggest(
        reportAt('unnamedOp', 5, 16),
        naming(
          lines(
            IMPORT,
            'export const load = op()(async function load(ctx) {',
            '  return ctx.deps;',
            '});',
            "export default op('charge')(async function charge() {",
            '  return 1;',
            '});',
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] an anonymous function expression and an expression-bodied arrow get the binding name',
    code: lines(
      IMPORT,
      'export const stamp = op()(async function (ctx) {',
      '  return ctx;',
      '});',
      'export const one = op()(async () => 1);',
    ),
    errors: [
      suggest(
        reportAt('unnamedOp', 2, 22),
        naming(
          lines(
            IMPORT,
            "export const stamp = op('stamp')(async function (ctx) {",
            '  return ctx;',
            '});',
            'export const one = op()(async () => 1);',
          ),
        ),
      ),
      suggest(
        reportAt('unnamedOp', 5, 20),
        naming(
          lines(
            IMPORT,
            'export const stamp = op()(async function (ctx) {',
            '  return ctx;',
            '});',
            "export const one = op('one')(async () => 1);",
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] a body that uses this or its own binding name still gets the suggestion, the body is not rewritten',
    code: lines(
      IMPORT,
      'export function build(this: { id: number }) {',
      '  const inner = op()(async () => {',
      '    return this.id;',
      '  });',
      '  return inner;',
      '}',
      'const again = op()(async ({ use }) => {',
      '  return use(again);',
      '});',
      'export { again };',
    ),
    errors: [
      suggest(
        reportAt('unnamedOp', 3, 17),
        naming(
          lines(
            IMPORT,
            'export function build(this: { id: number }) {',
            "  const inner = op('inner')(async () => {",
            '    return this.id;',
            '  });',
            '  return inner;',
            '}',
            'const again = op()(async ({ use }) => {',
            '  return use(again);',
            '});',
            'export { again };',
          ),
        ),
      ),
      suggest(
        reportAt('unnamedOp', 8, 15),
        naming(
          lines(
            IMPORT,
            'export function build(this: { id: number }) {',
            '  const inner = op()(async () => {',
            '    return this.id;',
            '  });',
            '  return inner;',
            '}',
            "const again = op('again')(async ({ use }) => {",
            '  return use(again);',
            '});',
            'export { again };',
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] an op that is not bound to a constant and has no named body function is reported without a suggestion',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare const deps: object;',
      'export const result = run(op()(async () => 1), deps);',
      'export default op()(async () => 2);',
    ),
    errors: [suggest(reportAt('unnamedOp', 3, 27), []), suggest(reportAt('unnamedOp', 4, 16), [])],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] a body given as an identifier is judged too, the argument is needed',
    code: lines(
      IMPORT,
      'declare const body: () => Promise<number>;',
      'export const fromRef = op()(body);',
    ),
    errors: [
      suggest(
        reportAt('unnamedOp', 3, 24),
        naming(
          lines(
            IMPORT,
            'declare const body: () => Promise<number>;',
            "export const fromRef = op('fromRef')(body);",
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] an empty or blank string is no name, the suggestion replaces it with the binding name',
    code: lines(
      IMPORT,
      "export const blank = op('')(async () => 1);",
      "export const spaced = op('  ')(async () => 2);",
    ),
    errors: [
      suggest(
        reportAt('unnamedOp', 2, 22),
        naming(
          lines(
            IMPORT,
            "export const blank = op('blank')(async () => 1);",
            "export const spaced = op('  ')(async () => 2);",
          ),
        ),
      ),
      suggest(
        reportAt('unnamedOp', 3, 23),
        naming(
          lines(
            IMPORT,
            "export const blank = op('')(async () => 1);",
            "export const spaced = op('spaced')(async () => 2);",
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] a template, an identifier or a call as name is reported without a suggestion',
    code: lines(
      IMPORT,
      'declare const dynamic: string;',
      'export const a = op(`audit`)(async () => 1);',
      'export const b = op(dynamic)(async () => 2);',
      'export const c = op(`x${dynamic}`)(async () => 3);',
      'export const d = op(String(dynamic))(async () => 4);',
    ),
    errors: [
      suggest(reportAt('unnamedOp', 3, 18), []),
      suggest(reportAt('unnamedOp', 4, 18), []),
      suggest(reportAt('unnamedOp', 5, 18), []),
      suggest(reportAt('unnamedOp', 6, 18), []),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] same output in all hosts',
    code: lines(IMPORT, 'export const refund = op()(async (ctx) => {', '  return ctx.deps;', '});'),
    errors: [
      suggest(
        reportAt('unnamedOp', 2, 23),
        naming(
          lines(
            IMPORT,
            "export const refund = op('refund')(async (ctx) => {",
            '  return ctx.deps;',
            '});',
          ),
        ),
      ),
    ],
    output: null,
  },
];

runRuleCases('name-your-ops', nameYourOpsRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('name-your-ops options', () => {
  it('[name-your-ops] accepts no option', () => {
    expect(acceptsOptions('name-your-ops', nameYourOpsRule, [])).toBe(true);
  });
  it('[name-your-ops] rejects the removed option requireNameArgument and unknown properties', () => {
    expect(acceptsOptions('name-your-ops', nameYourOpsRule, [{ requireNameArgument: true }])).toBe(
      false,
    );
    expect(acceptsOptions('name-your-ops', nameYourOpsRule, [{ requireNameArgument: 'yes' }])).toBe(
      false,
    );
    expect(acceptsOptions('name-your-ops', nameYourOpsRule, [{ other: true }])).toBe(false);
  });
});
