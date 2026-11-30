/*
# Feature: yagni-effect/explicit-concurrency (packages/lint, src/rules/explicit-concurrency.ts)

Task T-930 (lint backlog batch B, plan row §3.2b P1, proposed; QG-15; DV-10; Q-P3-23 item 1; ⚑ LB-01). Catalogue row `explicit-concurrency`, severity warn, needs syntax, fix `suggestion`, engine L1, preset: none (⚑ LB-01: built and registered, in no preset until the user decides). Rule name in configs: `@better-effect/explicit-concurrency`. Unit tests are generated from this BDD description.

Status of the rule (⚑ LB-01): the plan marks it open (Q-P3-23). D1 DL-59 (30 Nov) has since decided that `all` is parallel by default, like `Promise.all`, and the deviation row DV-10 names only the migration codemod (which writes `concurrency: 1` where Effect had no option) as enforcement. The rule is therefore possibly superseded; it is built as an opt-in style rule for teams that want every `all` to state how many ops run at once, and no preset enables it. Confirm drop or keep with the user (LB-01).

Message ids and text (catalogue):
- `missingConcurrency` (the report): "`all` is called without `concurrency`, so a reader has to know the default. Fix: State it, for example `{ concurrency: 1 }` or `{ concurrency: 'unbounded' }`."
- `addConcurrencyOne` (suggestion): what "Run the ops one after another"; fix "Add `concurrency: 1` to the options".
- `addConcurrencyUnbounded` (suggestion): what "Start all ops at once, as `Promise.all` does"; fix "Add `concurrency: 'unbounded'` to the options". `'unbounded'` is the core spelling in `AllOptions` (`packages/core/src/types.ts`).

Rule contract:
- Severity `warn`; no options; mode `syntax`, no type information; identical in oxlint, ESLint 10 and rslint. `all` and `allSettled` are in `@better-effect/core` wave A (`packages/core/src/all.ts`), so the rule is not dormant.
- Recognised call: `all(ops, options?)` or `allSettled(ops, options?)` where the callee is imported from `@better-effect/core` (alias and namespace member followed, `core.all(...)` counts). The first argument may be an array or a record. A callee of another library is not judged.
- Reported node: the call expression, position of the callee start. Reported when: there is no second argument (including a call with no arguments), or the second argument is an object literal with no property named `concurrency` (identifier or string key). An object literal that contains a spread element and no explicit `concurrency` key is ALSO reported (the point of the rule is that a reader sees the value), but without suggestions. Differs on purpose from `explicit-scope-exit`, which accepts spreads.
- Not reported: an object literal that has the key `concurrency` with any value (`undefined` included: a wrong value is a type matter), and a second argument that is not an object literal (identifier, call, conditional: the rule cannot see inside).
- Suggestions, in this order: `addConcurrencyOne` then `addConcurrencyUnbounded`; never an autofix (choosing one changes behaviour). No second argument: insert `, { concurrency: <value> }` directly after the first argument (before a trailing comma when present). Empty object literal `{}`: becomes `{ concurrency: <value> }`. Object literal with other keys and no spread: the key goes in as the FIRST property (`{ concurrency: <value>, other: 1 }`), same placement as `explicit-scope-exit`. No suggestion for a call with no arguments or an object literal with a spread.
- Idempotent: the suggested code reports nothing.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the suggested outputs). Positions are 1-based line:column of the reported node, verified by script.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/explicit-concurrency` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And no type information is used
```

```gherkin
@rule:explicit-concurrency @phase3 @catalogue:P1 @fix:suggest @QG-15 @DV-10 @DL-59 @⚑LB-01
Scenario: `all` without options is reported with two suggestions
  Given the source below
  When the rule runs
  Then it reports `missingConcurrency` at 4:21 covering "all([a, b])"
  And it offers suggestions `addConcurrencyOne` first and `addConcurrencyUnbounded` second, and no autofix
  And applying `addConcurrencyOne` gives the second block
  And applying `addConcurrencyUnbounded` gives the third block
```
```ts
import { all, op } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const both = all([a, b]);
```
```ts
import { all, op } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const both = all([a, b], { concurrency: 1 });
```
```ts
import { all, op } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const both = all([a, b], { concurrency: 'unbounded' });
```

```gherkin
@rule:explicit-concurrency @phase3 @catalogue:P1 @fix:suggest @QG-15 @DV-10 @DL-59 @⚑LB-01
Scenario: an empty options literal is filled in
  Given the source below
  When the rule runs
  Then it reports `missingConcurrency` at 4:21 covering "all([a, b], {})"
  And applying `addConcurrencyOne` gives the second block
```
```ts
import { all, op } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const both = all([a, b], {});
```
```ts
import { all, op } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const both = all([a, b], { concurrency: 1 });
```

```gherkin
@rule:explicit-concurrency @phase3 @catalogue:P1 @fix:suggest @QG-15 @DV-10 @DL-59 @⚑LB-01
Scenario: `allSettled` over a record, with a trailing comma after the first argument
  Given the source below
  When the rule runs
  Then it reports `missingConcurrency` at 3:24 covering "allSettled("
  And applying `addConcurrencyUnbounded` gives the second block
```
```ts
import { allSettled, op } from '@better-effect/core';
const a = op()(async () => 1);
export const settled = allSettled(
  { first: a, second: a },
);
```
```ts
import { allSettled, op } from '@better-effect/core';
const a = op()(async () => 1);
export const settled = allSettled(
  { first: a, second: a }, { concurrency: 'unbounded' },
);
```

```gherkin
@rule:explicit-concurrency @phase3 @catalogue:P1 @fix:suggest @QG-15 @DV-10 @DL-59 @⚑LB-01
Scenario: an aliased import and a namespace member are followed
  Given the source below
  When the rule runs
  Then it reports `missingConcurrency` at 4:22 covering "every([a])"
  And it reports `missingConcurrency` at 5:23 covering "core.all([a])"
  And applying `addConcurrencyOne` to the second gives `core.all([a], { concurrency: 1 })`
```
```ts
import * as core from '@better-effect/core';
import { all as every, op } from '@better-effect/core';
const a = op()(async () => 1);
export const first = every([a]);
export const second = core.all([a]);
```
```ts
import * as core from '@better-effect/core';
import { all as every, op } from '@better-effect/core';
const a = op()(async () => 1);
export const first = every([a]);
export const second = core.all([a], { concurrency: 1 });
```

```gherkin
@rule:explicit-concurrency @phase3 @catalogue:P1 @fix:none @QG-15 @DV-10 @DL-59 @⚑LB-01
Scenario: exceptional: a spread in the options is reported without suggestions
  Given the source below
  When the rule runs
  Then it reports `missingConcurrency` at 5:23 covering "all([a], { ...base })"
  And it offers no suggestion
```
```ts
import { all, op } from '@better-effect/core';
import type { AllOptions } from '@better-effect/core';
const a = op()(async () => 1);
declare const base: AllOptions;
export const spread = all([a], { ...base });
```

```gherkin
@rule:explicit-concurrency @phase3 @catalogue:P1 @fix:none @QG-15 @DV-10 @DL-59 @⚑LB-01
Scenario: exceptional: `all()` with no argument is reported without suggestions
  Given the source below
  When the rule runs
  Then it reports `missingConcurrency` at 3:22 covering "all()"
  And it offers no suggestion
```
```ts
import { all } from '@better-effect/core';
declare const none: never;
export const empty = all();
void none;
```

```gherkin
@rule:explicit-concurrency @phase3 @catalogue:P1 @fix:none @QG-15 @DV-10 @DL-59 @⚑LB-01
Scenario: valid: `concurrency` stated, an options identifier, and an options call
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { all, allSettled, op } from '@better-effect/core';
import type { AllOptions } from '@better-effect/core';
const a = op()(async () => 1);
declare const options: AllOptions;
declare function pick(): AllOptions;
export const v1 = all([a], { concurrency: 4 });
export const v2 = all([a, a], { concurrency: 'unbounded' });
export const v3 = allSettled([a], { 'concurrency': 1 });
export const v4 = all([a], { concurrency: undefined });
export const v5 = all([a], options);
export const v6 = all([a], pick());
```

```gherkin
@rule:explicit-concurrency @phase3 @catalogue:P1 @fix:none @QG-15 @DV-10 @DL-59 @⚑LB-01
Scenario: valid: an `all` of another library and `Promise.all`
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { all } from 'some-collection-lib';
export async function plain(): Promise<void> {
  all([1, 2]);
  await Promise.all([Promise.resolve(1)]);
}
```

```gherkin
@rule:explicit-concurrency @phase3 @catalogue:P1 @fix:suggest @QG-15 @DV-10 @DL-59 @⚑LB-01
Scenario: idempotent: the code produced by a suggestion is clean
  Given the source below (the output of the suggestion for an empty literal)
  When the rule runs
  Then it reports nothing
```
```ts
import { all, op } from '@better-effect/core';
const job = op()(async () => 'x');
export const done = all([job, job, job], { concurrency: 2 });
```

```gherkin
@rule:explicit-concurrency @phase3 @catalogue:P1 @fix:suggest @QG-15 @DV-10 @DL-59 @⚑LB-01
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `missingConcurrency` at 3:21 covering "all([x, y, z])" with the same message text
  And every host offers the same two suggestions, in the same order, with the same outputs
```
```ts
import { all, op } from '@better-effect/core';
const x = op()(async () => 1), y = x, z = x;
export const trio = all([x, y, z]);
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { explicitConcurrencyRule } from '../../src/rules/explicit-concurrency.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:explicit-concurrency @phase3 @catalogue:P1 @fix:none @QG-15 @DV-10 @DL-59 @⚑LB-01
  {
    name: '[explicit-concurrency] valid: `concurrency` stated, an options identifier, and an options call',
    code: lines(
      "import { all, allSettled, op } from '@better-effect/core';",
      "import type { AllOptions } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'declare const options: AllOptions;',
      'declare function pick(): AllOptions;',
      'export const v1 = all([a], { concurrency: 4 });',
      "export const v2 = all([a, a], { concurrency: 'unbounded' });",
      "export const v3 = allSettled([a], { 'concurrency': 1 });",
      'export const v4 = all([a], { concurrency: undefined });',
      'export const v5 = all([a], options);',
      'export const v6 = all([a], pick());',
    ),
  },
  // @rule:explicit-concurrency @phase3 @catalogue:P1 @fix:none @QG-15 @DV-10 @DL-59 @⚑LB-01
  {
    name: '[explicit-concurrency] valid: an `all` of another library and `Promise.all`',
    code: lines(
      "import { all } from 'some-collection-lib';",
      'export async function plain(): Promise<void> {',
      '  all([1, 2]);',
      '  await Promise.all([Promise.resolve(1)]);',
      '}',
    ),
  },
  // @rule:explicit-concurrency @phase3 @catalogue:P1 @fix:suggest @QG-15 @DV-10 @DL-59 @⚑LB-01
  {
    name: '[explicit-concurrency] idempotent: the code produced by a suggestion is clean',
    code: lines(
      "import { all, op } from '@better-effect/core';",
      "const job = op()(async () => 'x');",
      'export const done = all([job, job, job], { concurrency: 2 });',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:explicit-concurrency @phase3 @catalogue:P1 @fix:suggest @QG-15 @DV-10 @DL-59 @⚑LB-01
  {
    name: '[explicit-concurrency] `all` without options is reported with two suggestions',
    code: lines(
      "import { all, op } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const both = all([a, b]);',
    ),
    errors: [
      suggest(reportAt('missingConcurrency', 4, 21), [
        {
          messageId: 'addConcurrencyOne',
          output: lines(
            "import { all, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'const b = op()(async () => 2);',
            'export const both = all([a, b], { concurrency: 1 });',
          ),
        },
        {
          messageId: 'addConcurrencyUnbounded',
          output: lines(
            "import { all, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'const b = op()(async () => 2);',
            "export const both = all([a, b], { concurrency: 'unbounded' });",
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:explicit-concurrency @phase3 @catalogue:P1 @fix:suggest @QG-15 @DV-10 @DL-59 @⚑LB-01
  {
    name: '[explicit-concurrency] an empty options literal is filled in',
    code: lines(
      "import { all, op } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const both = all([a, b], {});',
    ),
    errors: [
      suggest(reportAt('missingConcurrency', 4, 21), [
        {
          messageId: 'addConcurrencyOne',
          output: lines(
            "import { all, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'const b = op()(async () => 2);',
            'export const both = all([a, b], { concurrency: 1 });',
          ),
        },
        {
          messageId: 'addConcurrencyUnbounded',
          output: lines(
            "import { all, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'const b = op()(async () => 2);',
            "export const both = all([a, b], { concurrency: 'unbounded' });",
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:explicit-concurrency @phase3 @catalogue:P1 @fix:suggest @QG-15 @DV-10 @DL-59 @⚑LB-01
  {
    name: '[explicit-concurrency] `allSettled` over a record, with a trailing comma after the first argument',
    code: lines(
      "import { allSettled, op } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'export const settled = allSettled(',
      '  { first: a, second: a },',
      ');',
    ),
    errors: [
      suggest(reportAt('missingConcurrency', 3, 24), [
        {
          messageId: 'addConcurrencyOne',
          output: lines(
            "import { allSettled, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'export const settled = allSettled(',
            '  { first: a, second: a }, { concurrency: 1 },',
            ');',
          ),
        },
        {
          messageId: 'addConcurrencyUnbounded',
          output: lines(
            "import { allSettled, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'export const settled = allSettled(',
            "  { first: a, second: a }, { concurrency: 'unbounded' },",
            ');',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:explicit-concurrency @phase3 @catalogue:P1 @fix:suggest @QG-15 @DV-10 @DL-59 @⚑LB-01
  {
    name: '[explicit-concurrency] an aliased import and a namespace member are followed',
    code: lines(
      "import * as core from '@better-effect/core';",
      "import { all as every, op } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'export const first = every([a]);',
      'export const second = core.all([a]);',
    ),
    errors: [
      suggest(reportAt('missingConcurrency', 4, 22), [
        {
          messageId: 'addConcurrencyOne',
          output: lines(
            "import * as core from '@better-effect/core';",
            "import { all as every, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'export const first = every([a], { concurrency: 1 });',
            'export const second = core.all([a]);',
          ),
        },
        {
          messageId: 'addConcurrencyUnbounded',
          output: lines(
            "import * as core from '@better-effect/core';",
            "import { all as every, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            "export const first = every([a], { concurrency: 'unbounded' });",
            'export const second = core.all([a]);',
          ),
        },
      ]),
      suggest(reportAt('missingConcurrency', 5, 23), [
        {
          messageId: 'addConcurrencyOne',
          output: lines(
            "import * as core from '@better-effect/core';",
            "import { all as every, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'export const first = every([a]);',
            'export const second = core.all([a], { concurrency: 1 });',
          ),
        },
        {
          messageId: 'addConcurrencyUnbounded',
          output: lines(
            "import * as core from '@better-effect/core';",
            "import { all as every, op } from '@better-effect/core';",
            'const a = op()(async () => 1);',
            'export const first = every([a]);',
            "export const second = core.all([a], { concurrency: 'unbounded' });",
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:explicit-concurrency @phase3 @catalogue:P1 @fix:none @QG-15 @DV-10 @DL-59 @⚑LB-01
  {
    name: '[explicit-concurrency] exceptional: a spread in the options is reported without suggestions',
    code: lines(
      "import { all, op } from '@better-effect/core';",
      "import type { AllOptions } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'declare const base: AllOptions;',
      'export const spread = all([a], { ...base });',
    ),
    errors: [suggest(reportAt('missingConcurrency', 5, 23), [])],
    output: null,
  },
  // @rule:explicit-concurrency @phase3 @catalogue:P1 @fix:none @QG-15 @DV-10 @DL-59 @⚑LB-01
  {
    name: '[explicit-concurrency] exceptional: `all()` with no argument is reported without suggestions',
    code: lines(
      "import { all } from '@better-effect/core';",
      'declare const none: never;',
      'export const empty = all();',
      'void none;',
    ),
    errors: [suggest(reportAt('missingConcurrency', 3, 22), [])],
    output: null,
  },
  // @rule:explicit-concurrency @phase3 @catalogue:P1 @fix:suggest @QG-15 @DV-10 @DL-59 @⚑LB-01
  {
    name: '[explicit-concurrency] same output in all hosts',
    code: lines(
      "import { all, op } from '@better-effect/core';",
      'const x = op()(async () => 1), y = x, z = x;',
      'export const trio = all([x, y, z]);',
    ),
    errors: [
      suggest(reportAt('missingConcurrency', 3, 21), [
        {
          messageId: 'addConcurrencyOne',
          output: lines(
            "import { all, op } from '@better-effect/core';",
            'const x = op()(async () => 1), y = x, z = x;',
            'export const trio = all([x, y, z], { concurrency: 1 });',
          ),
        },
        {
          messageId: 'addConcurrencyUnbounded',
          output: lines(
            "import { all, op } from '@better-effect/core';",
            'const x = op()(async () => 1), y = x, z = x;',
            "export const trio = all([x, y, z], { concurrency: 'unbounded' });",
          ),
        },
      ]),
    ],
    output: null,
  },
];

runRuleCases(
  'explicit-concurrency',
  explicitConcurrencyRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
