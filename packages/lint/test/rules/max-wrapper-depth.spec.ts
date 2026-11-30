/*
# Feature: max-wrapper-depth (packages/lint, src/rules/max-wrapper-depth.ts)

Task T-944 (lint backlog batch C, REPLAN-lint-backlog-2026-11-30). Catalogue row #45 `max-wrapper-depth` (QG-11; voice decision: error, option 2), severity error, needs syntax-subset, fix suggestion, engine L1, preset R. Rule name in configs: `@better-effect/max-wrapper-depth`. Unit tests are generated from this BDD description.

A wrapper such as `timeout`, `retry`, `memo` or `traced` takes an op and gives back an op. Three or more of them nested in one expression read inside out and hide which step carries which policy. The voice decision caps the nesting at 2; the way out is to name the inner step as a constant and wrap that constant.

Rule contract:
- Message `wrapperTooDeep` (report): "Wrappers are nested {{depth}} deep, more than the limit of {{max}}. Fix: name the inner step as a constant, then wrap that constant."
- Message `extractInner` (suggestion): "The inner wrappers can be a constant of their own. Fix: move them into `const {{name}}` and wrap that constant."
- Options: `max: number` (default `DEFAULT_MAX_WRAPPER_DEPTH = 2`). Schema: an object with the optional property `max`, an integer of at least 1, no other properties.
- Wrapper: a call whose callee is an identifier imported (alias aware) from a `@better-effect/*` package under one of the names in the kit constant `WRAPPER_NAMES`: `timeout`, `recover`, `map`, `mapError`, `tap`, `orElse`, `provide`, `shield` (core), `retry` (schedule), `memo` (cache), `traced` (otel). A function of the same name from another package, or a local one, is not a wrapper.
- Chain and depth (kit `wrapperChain`): starting at a wrapper call, the chain continues into the first argument that is itself a wrapper call; any other argument (an op identifier, an op build, a string name, an option object, a number) ends the chain. Depth is the number of wrapper calls on the chain. A non-wrapper call in the middle breaks the chain: `retry(custom(timeout(timeout(base))))` has a chain of depth 1 at `retry` and a separate chain of depth 2 at the inner `timeout`.
- Reported when the depth is greater than `max`, once per chain, on the outermost wrapper call (never on inner calls of the same chain), covering the call text from the callee name. Message data: `depth`, `max`.
- Suggestion `extractInner`, only when the outermost call is the initialiser of a `const` declarator whose statement can take a statement before it (a declaration at module level, `export const`, or in a block of a function): the call at nesting level `max + 1` of the chain (counting the outermost as level 1) is moved into a new constant placed right before the statement, and replaced by its name. The new name is `<binding>Inner`, made unique with the kit `freshName` (`chargeInner`, `chargeInner1`, ...). The moved part may itself be deeper than `max`; the next run then reports it again.
- No suggestion when the chain is an argument of another call, a return value, a property value or any other position that is not a `const` initialiser; the report stays.
- Same diagnostics and positions in oxlint, ESLint 10 and rslint; no type information; no autofix.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the suggested output when a suggestion applies). Positions are 1-based line:column of the reported node; `covering "text"` names the text the node starts with.

Background:
```gherkin
Background:
  Given the rule `@better-effect/max-wrapper-depth` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the option `max` is 2 unless a scenario sets it
  And the host is any of oxlint, ESLint 10 or rslint
```

```gherkin
@rule:max-wrapper-depth @phase3 @catalogue:45 @fix:suggest @QG-11
Scenario: three nested wrappers are reported on the outermost call with a suggestion
  Given the source below
  When the rule runs
  Then it reports `wrapperTooDeep` at 6:16 covering "retry(timeout(traced('charge', base), 5_000), { times: 3, delay: 100 })"
  And it offers suggestion `extractInner` and no autofix
  And applying the suggestion gives the second block
```
```ts
import { op, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
import { traced } from '@better-effect/otel';
const base = op()(async () => 1);

const charge = retry(timeout(traced('charge', base), 5_000), { times: 3, delay: 100 });
export { charge };
```
```ts
import { op, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
import { traced } from '@better-effect/otel';
const base = op()(async () => 1);

const chargeInner = traced('charge', base);
const charge = retry(timeout(chargeInner, 5_000), { times: 3, delay: 100 });
export { charge };
```

```gherkin
@rule:max-wrapper-depth @phase3 @catalogue:45 @fix:suggest @QG-11
Scenario: a chain of four is reported once, and the suggestion moves the part below the limit
  Given the source below
  When the rule runs
  Then it reports `wrapperTooDeep` exactly once, at 6:20 covering "retry(timeout(memo(traced('pay', base)), 5_000), { times: 2 })"
  And applying suggestion `extractInner` gives the second block, where the moved part has depth 2
```
```ts
import { op, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
import { memo } from '@better-effect/cache';
import { traced } from '@better-effect/otel';
export const base = op()(async () => 1);
export const pay = retry(timeout(memo(traced('pay', base)), 5_000), { times: 2 });
```
```ts
import { op, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
import { memo } from '@better-effect/cache';
import { traced } from '@better-effect/otel';
export const base = op()(async () => 1);
const payInner = memo(traced('pay', base));
export const pay = retry(timeout(payInner, 5_000), { times: 2 });
```

```gherkin
@rule:max-wrapper-depth @phase3 @catalogue:45 @fix:suggest @QG-11
Scenario: the new constant name is made unique
  Given the source below
  When the rule runs
  Then it reports `wrapperTooDeep` at 6:14 covering "retry(timeout(shield(base), 1_000), { times: 1 })"
  And applying suggestion `extractInner` gives the second block, with the name `callInner1`
```
```ts
import { op, shield, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
const base = op()(async () => 1);
const callInner = 0;
export { callInner };
const call = retry(timeout(shield(base), 1_000), { times: 1 });
export { call };
```
```ts
import { op, shield, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
const base = op()(async () => 1);
const callInner = 0;
export { callInner };
const callInner1 = shield(base);
const call = retry(timeout(callInner1, 1_000), { times: 1 });
export { call };
```

```gherkin
@rule:max-wrapper-depth @phase3 @catalogue:45 @fix:suggest @QG-11
Scenario: inside a function body the constant is placed in the same block
  Given the source below
  When the rule runs
  Then it reports `wrapperTooDeep` at 5:17 covering "retry(timeout(shield(base), 1_000), { times: 1 })"
  And applying suggestion `extractInner` gives the second block
```
```ts
import { op, shield, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
const base = op()(async () => 1);
export function make() {
  const local = retry(timeout(shield(base), 1_000), { times: 1 });
  return local;
}
```
```ts
import { op, shield, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
const base = op()(async () => 1);
export function make() {
  const localInner = shield(base);
  const local = retry(timeout(localInner, 1_000), { times: 1 });
  return local;
}
```

```gherkin
@rule:max-wrapper-depth @phase3 @catalogue:45 @fix:none @QG-11
Scenario: valid, depth 2 and chains split over constants are accepted
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
import { traced } from '@better-effect/otel';
const base = op()(async () => 1);
export const two = retry(timeout(base, 5_000), { times: 3 });
const t = timeout(traced('call', base), 5_000);
export const r = retry(t, { times: 3, delay: 100 });
```

```gherkin
@rule:max-wrapper-depth @phase3 @catalogue:45 @fix:none @QG-11
Scenario: valid, calls that are not better-effect wrappers do not count
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
import { retry } from 'some-http-lib';
import { timeout } from './local-wrappers';
declare function custom<T>(value: T): T;
const base = op()(async () => 1);
export const a = retry(timeout(retry(timeout(base))));
export const b = custom(custom(custom(base)));
```

```gherkin
@rule:max-wrapper-depth @phase3 @catalogue:45 @fix:none @QG-11
Scenario: a non-wrapper call in the middle breaks the chain, so each part is judged alone
  Given the source below
  When the rule runs
  Then it reports `wrapperTooDeep` at 5:31 covering "timeout(timeout(shield(base), 1_000), 2_000)" only
  And the outer `retry` (depth 1 up to `custom`) is not reported
```
```ts
import { op, shield, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
declare function custom<T>(value: T): T;
const base = op()(async () => 1);
export const x = retry(custom(timeout(timeout(shield(base), 1_000), 2_000)), { times: 1 });
```

```gherkin
@rule:max-wrapper-depth @phase3 @catalogue:45 @fix:suggest @QG-11
Scenario: option `max: 1` reports depth 2
  Given the option `max: 1` and the source below
  When the rule runs
  Then it reports `wrapperTooDeep` at 4:14 covering "timeout(retry(base, { times: 2 }), 5_000)"
  And applying suggestion `extractInner` gives the second block
```
```ts
import { op, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
const base = op()(async () => 1);
const slow = timeout(retry(base, { times: 2 }), 5_000);
export { slow };
```
```ts
import { op, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
const base = op()(async () => 1);
const slowInner = retry(base, { times: 2 });
const slow = timeout(slowInner, 5_000);
export { slow };
```

```gherkin
@rule:max-wrapper-depth @phase3 @catalogue:45 @fix:none @QG-11
Scenario: exceptional, a chain inside a call argument is reported without a suggestion
  Given the source below
  When the rule runs
  Then it reports `wrapperTooDeep` at 5:24 covering "retry(timeout(shield(base), 1_000), { times: 1 })"
  And no suggestion is offered, because the chain is not the initialiser of a constant
```
```ts
import { op, run, shield, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
declare const deps: object;
const base = op()(async () => 1);
export const out = run(retry(timeout(shield(base), 1_000), { times: 1 }), deps);
```

```gherkin
@rule:max-wrapper-depth @phase3 @catalogue:45 @fix:none @QG-11
Scenario: exceptional, a returned chain is reported without a suggestion
  Given the source below
  When the rule runs
  Then it reports `wrapperTooDeep` at 5:10 covering "retry(timeout(shield(base), 2_000), { times: 2 })"
  And no suggestion is offered
```
```ts
import { op, shield, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
const base = op()(async () => 1);
export function build() {
  return retry(timeout(shield(base), 2_000), { times: 2 });
}
```

```gherkin
@rule:max-wrapper-depth @phase3 @catalogue:45 @fix:none @QG-11
Scenario: invalid option values are rejected by the schema
  Given the option objects `{ max: 0 }`, `{ max: 1.5 }`, `{ max: '2' }` and `{ other: true }`
  Then each is rejected, and `{ max: 3 }` and no option are accepted
```

```gherkin
@rule:max-wrapper-depth @phase3 @catalogue:45 @fix:suggest @QG-11
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `wrapperTooDeep` at 3:21 covering "recover(timeout(shield(core), 500), {})" with the same message text
  And every host offers suggestion `extractInner` with the same output
```
```ts
import { op, recover, shield, timeout } from '@better-effect/core';
const core = op()(async () => 2);
export const safe = recover(timeout(shield(core), 500), {});
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { maxWrapperDepthRule } from '../../src/rules/max-wrapper-depth.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:max-wrapper-depth @phase3 @catalogue:45 @fix:none @QG-11
  {
    name: '[max-wrapper-depth] valid, depth 2 and chains split over constants are accepted',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      "import { traced } from '@better-effect/otel';",
      'const base = op()(async () => 1);',
      'export const two = retry(timeout(base, 5_000), { times: 3 });',
      "const t = timeout(traced('call', base), 5_000);",
      'export const r = retry(t, { times: 3, delay: 100 });',
    ),
  },
  // @rule:max-wrapper-depth @phase3 @catalogue:45 @fix:none @QG-11
  {
    name: '[max-wrapper-depth] valid, calls that are not better-effect wrappers do not count',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { retry } from 'some-http-lib';",
      "import { timeout } from './local-wrappers';",
      'declare function custom<T>(value: T): T;',
      'const base = op()(async () => 1);',
      'export const a = retry(timeout(retry(timeout(base))));',
      'export const b = custom(custom(custom(base)));',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:max-wrapper-depth @phase3 @catalogue:45 @fix:suggest @QG-11
  {
    name: '[max-wrapper-depth] three nested wrappers are reported on the outermost call with a suggestion',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      "import { traced } from '@better-effect/otel';",
      'const base = op()(async () => 1);',
      '',
      "const charge = retry(timeout(traced('charge', base), 5_000), { times: 3, delay: 100 });",
      'export { charge };',
    ),
    errors: [
      suggest(reportAt('wrapperTooDeep', 6, 16, { depth: 3, max: 2 }), [
        {
          messageId: 'extractInner',
          output: lines(
            "import { op, timeout } from '@better-effect/core';",
            "import { retry } from '@better-effect/schedule';",
            "import { traced } from '@better-effect/otel';",
            'const base = op()(async () => 1);',
            '',
            "const chargeInner = traced('charge', base);",
            'const charge = retry(timeout(chargeInner, 5_000), { times: 3, delay: 100 });',
            'export { charge };',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:max-wrapper-depth @phase3 @catalogue:45 @fix:suggest @QG-11
  {
    name: '[max-wrapper-depth] a chain of four is reported once, and the suggestion moves the part below the limit',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      "import { memo } from '@better-effect/cache';",
      "import { traced } from '@better-effect/otel';",
      'export const base = op()(async () => 1);',
      "export const pay = retry(timeout(memo(traced('pay', base)), 5_000), { times: 2 });",
    ),
    errors: [
      suggest(reportAt('wrapperTooDeep', 6, 20, { depth: 4, max: 2 }), [
        {
          messageId: 'extractInner',
          output: lines(
            "import { op, timeout } from '@better-effect/core';",
            "import { retry } from '@better-effect/schedule';",
            "import { memo } from '@better-effect/cache';",
            "import { traced } from '@better-effect/otel';",
            'export const base = op()(async () => 1);',
            "const payInner = memo(traced('pay', base));",
            'export const pay = retry(timeout(payInner, 5_000), { times: 2 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:max-wrapper-depth @phase3 @catalogue:45 @fix:suggest @QG-11
  {
    name: '[max-wrapper-depth] the new constant name is made unique',
    code: lines(
      "import { op, shield, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const base = op()(async () => 1);',
      'const callInner = 0;',
      'export { callInner };',
      'const call = retry(timeout(shield(base), 1_000), { times: 1 });',
      'export { call };',
    ),
    errors: [
      suggest(reportAt('wrapperTooDeep', 6, 14, { depth: 3, max: 2 }), [
        {
          messageId: 'extractInner',
          output: lines(
            "import { op, shield, timeout } from '@better-effect/core';",
            "import { retry } from '@better-effect/schedule';",
            'const base = op()(async () => 1);',
            'const callInner = 0;',
            'export { callInner };',
            'const callInner1 = shield(base);',
            'const call = retry(timeout(callInner1, 1_000), { times: 1 });',
            'export { call };',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:max-wrapper-depth @phase3 @catalogue:45 @fix:suggest @QG-11
  {
    name: '[max-wrapper-depth] inside a function body the constant is placed in the same block',
    code: lines(
      "import { op, shield, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const base = op()(async () => 1);',
      'export function make() {',
      '  const local = retry(timeout(shield(base), 1_000), { times: 1 });',
      '  return local;',
      '}',
    ),
    errors: [
      suggest(reportAt('wrapperTooDeep', 5, 17, { depth: 3, max: 2 }), [
        {
          messageId: 'extractInner',
          output: lines(
            "import { op, shield, timeout } from '@better-effect/core';",
            "import { retry } from '@better-effect/schedule';",
            'const base = op()(async () => 1);',
            'export function make() {',
            '  const localInner = shield(base);',
            '  const local = retry(timeout(localInner, 1_000), { times: 1 });',
            '  return local;',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:max-wrapper-depth @phase3 @catalogue:45 @fix:none @QG-11
  {
    name: '[max-wrapper-depth] a non-wrapper call in the middle breaks the chain, so each part is judged alone',
    code: lines(
      "import { op, shield, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'declare function custom<T>(value: T): T;',
      'const base = op()(async () => 1);',
      'export const x = retry(custom(timeout(timeout(shield(base), 1_000), 2_000)), { times: 1 });',
    ),
    errors: [suggest(reportAt('wrapperTooDeep', 5, 31, { depth: 3, max: 2 }), [])],
    output: null,
  },
  // @rule:max-wrapper-depth @phase3 @catalogue:45 @fix:suggest @QG-11
  {
    name: '[max-wrapper-depth] option max: 1 reports depth 2',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const base = op()(async () => 1);',
      'const slow = timeout(retry(base, { times: 2 }), 5_000);',
      'export { slow };',
    ),
    options: [{ max: 1 }],
    errors: [
      suggest(reportAt('wrapperTooDeep', 4, 14, { depth: 2, max: 1 }), [
        {
          messageId: 'extractInner',
          output: lines(
            "import { op, timeout } from '@better-effect/core';",
            "import { retry } from '@better-effect/schedule';",
            'const base = op()(async () => 1);',
            'const slowInner = retry(base, { times: 2 });',
            'const slow = timeout(slowInner, 5_000);',
            'export { slow };',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:max-wrapper-depth @phase3 @catalogue:45 @fix:none @QG-11
  {
    name: '[max-wrapper-depth] exceptional, a chain inside a call argument is reported without a suggestion',
    code: lines(
      "import { op, run, shield, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'declare const deps: object;',
      'const base = op()(async () => 1);',
      'export const out = run(retry(timeout(shield(base), 1_000), { times: 1 }), deps);',
    ),
    errors: [suggest(reportAt('wrapperTooDeep', 5, 24, { depth: 3, max: 2 }), [])],
    output: null,
  },
  // @rule:max-wrapper-depth @phase3 @catalogue:45 @fix:none @QG-11
  {
    name: '[max-wrapper-depth] exceptional, a returned chain is reported without a suggestion',
    code: lines(
      "import { op, shield, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const base = op()(async () => 1);',
      'export function build() {',
      '  return retry(timeout(shield(base), 2_000), { times: 2 });',
      '}',
    ),
    errors: [suggest(reportAt('wrapperTooDeep', 5, 10, { depth: 3, max: 2 }), [])],
    output: null,
  },
  // @rule:max-wrapper-depth @phase3 @catalogue:45 @fix:suggest @QG-11
  {
    name: '[max-wrapper-depth] same output in all hosts',
    code: lines(
      "import { op, recover, shield, timeout } from '@better-effect/core';",
      'const core = op()(async () => 2);',
      'export const safe = recover(timeout(shield(core), 500), {});',
    ),
    errors: [
      suggest(reportAt('wrapperTooDeep', 3, 21, { depth: 3, max: 2 }), [
        {
          messageId: 'extractInner',
          output: lines(
            "import { op, recover, shield, timeout } from '@better-effect/core';",
            'const core = op()(async () => 2);',
            'const safeInner = shield(core);',
            'export const safe = recover(timeout(safeInner, 500), {});',
          ),
        },
      ]),
    ],
    output: null,
  },
];

runRuleCases(
  'max-wrapper-depth',
  maxWrapperDepthRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('max-wrapper-depth options', () => {
  it('[max-wrapper-depth] accepts no option and an integer max of at least 1', () => {
    expect(acceptsOptions('max-wrapper-depth', maxWrapperDepthRule, [])).toBe(true);
    expect(acceptsOptions('max-wrapper-depth', maxWrapperDepthRule, [{ max: 3 }])).toBe(true);
  });
  it('[max-wrapper-depth] rejects zero, a fraction, a string and an unknown property', () => {
    expect(acceptsOptions('max-wrapper-depth', maxWrapperDepthRule, [{ max: 0 }])).toBe(false);
    expect(acceptsOptions('max-wrapper-depth', maxWrapperDepthRule, [{ max: 1.5 }])).toBe(false);
    expect(acceptsOptions('max-wrapper-depth', maxWrapperDepthRule, [{ max: '2' }])).toBe(false);
    expect(acceptsOptions('max-wrapper-depth', maxWrapperDepthRule, [{ other: true }])).toBe(false);
  });
});
