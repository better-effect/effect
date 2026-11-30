/*
# Feature: yagni-effect/no-underscore-tag (packages/lint, src/rules/no-underscore-tag.ts)

Task T-910 (lint backlog batch A, REPLAN 2026-11-30). Not in the 55-rule plan: it comes from D1 DL-58, effect-deviations DV-35 and G8 PC-118 (QG-12, QG-14), so there is no numbered catalogue row yet (T-991 adds it). Proposed row: severity warn, needs syntax, fix `suggestion`, engine L1, preset ⚑ (built and registered by T-990, in no preset until the user decides, DECISIONS-PENDING LB-02). Rule name in configs: `@better-effect/no-underscore-tag` (until PT-01 the prefix is `yagni-effect/`). Unit tests are generated from this BDD description.

DL-58 (30 Nov): errors are told apart by the platform `name` field, `_tag` goes. The rule finds every use of the `_tag` discriminant in user code so the rename pass can follow. Today core and the other tag rules still use `_tag` (⚑ LB-02, LB-03: the rule stays out of every preset until the core rename pass T-657/T-658 ships `name`), so it only reports and suggests; it never autofixes, because the rename changes behaviour until core switches.

Message ids and texts (proposed catalogue, "what is wrong. Fix: how"):
- `underscoreTag`: "The `_tag` field tells errors apart, but the platform `name` field is the discriminant. Fix: use `name` instead of `_tag`." No data. Reported on the `_tag` name node (see the report positions below).
- `useName` (suggestion on a member access only): "This reads `_tag`. Fix: read `name` instead." Output: the member expression `<object>._tag`, `<object>['_tag']`, `<object>?._tag` or `<object>?.['_tag']` becomes `<object>.name` (`<object>?.name` for the optional forms). Never an autofix (`@fix:suggest`).

Rule contract:
- Judged and reported: (1) a member access whose property is `_tag`, written `x._tag` or `x['_tag']` (also `x?._tag`), read or written, including the discriminant of a `switch`; reported on the property name node (the identifier `_tag` or the literal `'_tag'`), with the suggestion `useName`. (2) an object literal property, a property signature of an interface or a type literal, and a class property named `_tag` (identifier or quoted key) whose value or declared type is a string literal (a value may carry `as const`); reported on the key, no suggestion (the author renames the field and its producers together).
- Skipped: a literal listed in the option `ignoreTags` (the tag of an Effect data shape, which `no-effect-data-shape` owns): a property whose literal is listed is not reported; a member access that is compared (`===`, `!==`, `==`, `!=`) with a listed literal is not reported, and neither is the discriminant of a `switch` that has a `case` with a listed literal.
- Option `ignoreTags` (string array, default exported constant `DEFAULT_IGNORE_TAGS = ['Some', 'None', 'Left', 'Right', 'Success', 'Failure']`, the six Effect data-shape tags). Passing the option REPLACES the default list.
- Files that import `effect`, `effect/...` or `@effect/...` (import or export-from) are skipped as a whole: the migrate rules own them.
- Not judged: other names (`__tag`, `_tags`, `tag`, `name`, `kind`), destructuring (`const { _tag } = e`), indexed access types (`E['_tag']`) and a `_tag` property whose value is not a string literal. These are known gaps, pinned so that a later change is deliberate.
- Syntax only; `@typed` does not apply. Identical in oxlint, ESLint 10 and rslint. There is no autofix, so there is no idempotency scenario; after a suggestion is applied the rule reports nothing for that access.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the output of the suggestion when one applies). Positions are 1-based line:column with the text that starts there (`at L:C covering "text"`). The sources import nothing from Effect unless a scenario is about that.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-underscore-tag` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And the option `ignoreTags` is the default unless a scenario says otherwise
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @DV-35 @PC-118 @⚑LB-02
Scenario: `e._tag === 'NotFound'` is reported with the suggestion `e.name === 'NotFound'`
  Given the source below
  When the rule runs
  Then it reports `underscoreTag` at 4:9 covering "_tag"
  And it offers suggestion `useName` and no autofix
  And applying the suggestion gives the second block
```
```ts
import type { TaggedError } from '@better-effect/core';
type Failure = TaggedError<'NotFound'> | TaggedError<'Gone'>;
export function label(e: Failure): string {
  if (e._tag === 'NotFound') {
    return 'missing';
  }
  return 'gone';
}
```
```ts
import type { TaggedError } from '@better-effect/core';
type Failure = TaggedError<'NotFound'> | TaggedError<'Gone'>;
export function label(e: Failure): string {
  if (e.name === 'NotFound') {
    return 'missing';
  }
  return 'gone';
}
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
Scenario: `switch (e._tag)` is reported once on the member, the case labels are untouched
  Given the source below
  When the rule runs
  Then it reports `underscoreTag` at 4:13 covering "_tag"
  And it offers suggestion `useName` and no autofix
  And applying the suggestion gives the second block
```
```ts
import type { TaggedError } from '@better-effect/core';
declare const e: TaggedError<'A'> | TaggedError<'B'>;
export function code(): number {
  switch (e._tag) {
    case 'A':
      return 1;
    case 'B':
      return 2;
  }
}
```
```ts
import type { TaggedError } from '@better-effect/core';
declare const e: TaggedError<'A'> | TaggedError<'B'>;
export function code(): number {
  switch (e.name) {
    case 'A':
      return 1;
    case 'B':
      return 2;
  }
}
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
Scenario: exceptional, a bracket access and the optional forms are reported and rewritten to `.name`
  Given the source below
  When the rule runs
  Then it reports `underscoreTag` at 5:5 covering "'_tag'"
  And it reports `underscoreTag` at 6:10 covering "_tag"
  And it reports `underscoreTag` at 7:11 covering "'_tag'"
  And applying each suggestion `useName` gives the second block (one suggestion applied per report)
```
```ts
import type { TaggedError } from '@better-effect/core';
declare const e: TaggedError<'A'>;
declare const maybe: TaggedError<'A'> | undefined;
export const tags = [
  e['_tag'],
  maybe?._tag,
  maybe?.['_tag'],
];
```
```ts
import type { TaggedError } from '@better-effect/core';
declare const e: TaggedError<'A'>;
declare const maybe: TaggedError<'A'> | undefined;
export const tags = [
  e.name,
  maybe?.name,
  maybe?.name,
];
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
Scenario: a write `entry._tag = 'Retry'` is reported with a suggestion too
  Given the source below
  When the rule runs
  Then it reports `underscoreTag` at 3:9 covering "_tag"
  And applying the suggestion gives the second block
```
```ts
type Entry = Record<'_tag' | 'name', string>;
export function mark(entry: Entry): void {
  entry._tag = 'Retry';
}
```
```ts
type Entry = Record<'_tag' | 'name', string>;
export function mark(entry: Entry): void {
  entry.name = 'Retry';
}
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
Scenario: an object literal property is reported, no suggestion
  Given the source below
  When the rule runs
  Then it reports `underscoreTag` at 2:24 covering "_tag"
  And it reports `underscoreTag` at 3:25 covering "'_tag'"
  And no suggestion is offered, because renaming a field must follow its producers and consumers
```
```ts
declare const id: string;
export const first = { _tag: 'NotFound', id };
export const quoted = { '_tag': 'NotFound', id };
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
Scenario: an interface member, a type literal member and a class property are reported, no suggestion
  Given the source below
  When the rule runs
  Then it reports `underscoreTag` at 2:12 covering "_tag"
  And it reports `underscoreTag` at 4:31 covering "_tag"
  And it reports `underscoreTag` at 6:12 covering "_tag"
  And no suggestion is offered for any of them
```
```ts
export interface NotFound {
  readonly _tag: 'NotFound';
}
export type Gone = { readonly _tag: 'Gone' };
export class Offline {
  readonly _tag = 'Offline' as const;
}
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
Scenario: valid, the Effect data-shape tags are left to `no-effect-data-shape`
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
type Option = { readonly _tag: 'Some'; readonly value: number } | { readonly _tag: 'None' };
export const some: Option = { _tag: 'Some', value: 1 };
export function isSome(o: Option): boolean {
  return o._tag === 'Some';
}
type Either = { readonly _tag: 'Left'; readonly left: string } | { readonly _tag: 'Right'; readonly right: number };
export function side(e: Either): number {
  switch (e._tag) {
    case 'Left':
      return 0;
    case 'Right':
      return e.right;
  }
}
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
Scenario: valid, `name`, `kind` and other look-alike names are not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
declare const e: { readonly name: string; readonly kind: string; readonly __tag: string; readonly _tags: string };
export const parts = [e.name, e.kind, e.__tag, e._tags, e['name']];
export const shape = { name: 'NotFound', kind: 'data' };
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
Scenario: valid, known gaps are pinned: destructuring, an indexed access type and a non-literal value
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
declare const e: { readonly _tag: string };
declare const tag: string;
const { _tag } = e;
export type TagOf = (typeof e)['_tag'];
export const dynamic = { _tag: tag };
export { _tag };
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
Scenario: valid, a file that imports Effect is migration territory and is skipped as a whole
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { Option } from 'effect';
declare const e: { readonly _tag: 'NotFound' };
export const label = Option.some(e._tag === 'NotFound' ? { _tag: 'Gone' } : e);
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
Scenario: valid, an import from an `@effect/` package or an `effect/` subpath also skips the file
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { Schema } from '@effect/schema';
export { pipe } from 'effect/Function';
declare const e: { readonly _tag: 'NotFound' };
export const tag = e._tag;
export type Parsed = Schema.Schema<string>;
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
Scenario: option `ignoreTags` replaces the default list
  Given the option `ignoreTags` is `['Stripe']`
  And the source below
  When the rule runs
  Then it does not report the object literal with the listed tag `'Stripe'`
  And it reports `underscoreTag` at 4:23 covering "_tag" (the object literal with `'Some'`, no longer ignored) and offers no suggestion for it
  And it reports `underscoreTag` at 5:23 covering "_tag" and offers suggestion `useName` for the comparison with `'Some'`
```
```ts
import type { TaggedError } from '@better-effect/core';
declare const o: TaggedError<'Some'>;
export const stripe = { _tag: 'Stripe' };
export const some = { _tag: 'Some' };
export const same = o._tag === 'Some';
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
Scenario: the option schema accepts a string list and rejects anything else
  Given the option objects `{}` and `{ ignoreTags: ['Stripe', 'Retry'] }`
  Then the schema accepts both
  And the schema rejects `{ ignoreTags: 'Some' }`, `{ ignoreTags: [1] }` and `{ unknown: true }`
```

```gherkin
@rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
Scenario: same output in all hosts
  Given the source below
  When the rule runs
  Then oxlint, ESLint 10 and rslint report `underscoreTag` at 4:18 covering "_tag" with the same message text
  And each host offers suggestion `useName` and the same suggestion output, the second block
```
```ts
import type { TaggedError } from '@better-effect/core';
declare const failure: TaggedError<'Timeout'>;
export function isTimeout(): boolean {
  return failure._tag === 'Timeout';
}
```
```ts
import type { TaggedError } from '@better-effect/core';
declare const failure: TaggedError<'Timeout'>;
export function isTimeout(): boolean {
  return failure.name === 'Timeout';
}
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnderscoreTagRule } from '../../src/rules/no-underscore-tag.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] valid, the Effect data-shape tags are left to `no-effect-data-shape`',
    code: lines(
      "type Option = { readonly _tag: 'Some'; readonly value: number } | { readonly _tag: 'None' };",
      "export const some: Option = { _tag: 'Some', value: 1 };",
      'export function isSome(o: Option): boolean {',
      "  return o._tag === 'Some';",
      '}',
      "type Either = { readonly _tag: 'Left'; readonly left: string } | { readonly _tag: 'Right'; readonly right: number };",
      'export function side(e: Either): number {',
      '  switch (e._tag) {',
      "    case 'Left':",
      '      return 0;',
      "    case 'Right':",
      '      return e.right;',
      '  }',
      '}',
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] valid, `name`, `kind` and other look-alike names are not judged',
    code: lines(
      'declare const e: { readonly name: string; readonly kind: string; readonly __tag: string; readonly _tags: string };',
      "export const parts = [e.name, e.kind, e.__tag, e._tags, e['name']];",
      "export const shape = { name: 'NotFound', kind: 'data' };",
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] valid, known gaps are pinned: destructuring, an indexed access type and a non-literal value',
    code: lines(
      'declare const e: { readonly _tag: string };',
      'declare const tag: string;',
      'const { _tag } = e;',
      "export type TagOf = (typeof e)['_tag'];",
      'export const dynamic = { _tag: tag };',
      'export { _tag };',
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] valid, a file that imports Effect is migration territory and is skipped as a whole',
    code: lines(
      "import { Option } from 'effect';",
      "declare const e: { readonly _tag: 'NotFound' };",
      "export const label = Option.some(e._tag === 'NotFound' ? { _tag: 'Gone' } : e);",
    ),
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] valid, an import from an `@effect/` package or an `effect/` subpath also skips the file',
    code: lines(
      "import type { Schema } from '@effect/schema';",
      "export { pipe } from 'effect/Function';",
      "declare const e: { readonly _tag: 'NotFound' };",
      'export const tag = e._tag;',
      'export type Parsed = Schema.Schema<string>;',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @DV-35 @PC-118 @⚑LB-02
  {
    name: "[no-underscore-tag] `e._tag === 'NotFound'` is reported with the suggestion `e.name === 'NotFound'`",
    code: lines(
      "import type { TaggedError } from '@better-effect/core';",
      "type Failure = TaggedError<'NotFound'> | TaggedError<'Gone'>;",
      'export function label(e: Failure): string {',
      "  if (e._tag === 'NotFound') {",
      "    return 'missing';",
      '  }',
      "  return 'gone';",
      '}',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 4, 9), [
        {
          messageId: 'useName',
          output: lines(
            "import type { TaggedError } from '@better-effect/core';",
            "type Failure = TaggedError<'NotFound'> | TaggedError<'Gone'>;",
            'export function label(e: Failure): string {',
            "  if (e.name === 'NotFound') {",
            "    return 'missing';",
            '  }',
            "  return 'gone';",
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] `switch (e._tag)` is reported once on the member, the case labels are untouched',
    code: lines(
      "import type { TaggedError } from '@better-effect/core';",
      "declare const e: TaggedError<'A'> | TaggedError<'B'>;",
      'export function code(): number {',
      '  switch (e._tag) {',
      "    case 'A':",
      '      return 1;',
      "    case 'B':",
      '      return 2;',
      '  }',
      '}',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 4, 13), [
        {
          messageId: 'useName',
          output: lines(
            "import type { TaggedError } from '@better-effect/core';",
            "declare const e: TaggedError<'A'> | TaggedError<'B'>;",
            'export function code(): number {',
            '  switch (e.name) {',
            "    case 'A':",
            '      return 1;',
            "    case 'B':",
            '      return 2;',
            '  }',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] exceptional, a bracket access and the optional forms are reported and rewritten to `.name`',
    code: lines(
      "import type { TaggedError } from '@better-effect/core';",
      "declare const e: TaggedError<'A'>;",
      "declare const maybe: TaggedError<'A'> | undefined;",
      'export const tags = [',
      "  e['_tag'],",
      '  maybe?._tag,',
      "  maybe?.['_tag'],",
      '];',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 5, 5), [
        {
          messageId: 'useName',
          output: lines(
            "import type { TaggedError } from '@better-effect/core';",
            "declare const e: TaggedError<'A'>;",
            "declare const maybe: TaggedError<'A'> | undefined;",
            'export const tags = [',
            '  e.name,',
            '  maybe?._tag,',
            "  maybe?.['_tag'],",
            '];',
          ),
        },
      ]),
      suggest(reportAt('underscoreTag', 6, 10), [
        {
          messageId: 'useName',
          output: lines(
            "import type { TaggedError } from '@better-effect/core';",
            "declare const e: TaggedError<'A'>;",
            "declare const maybe: TaggedError<'A'> | undefined;",
            'export const tags = [',
            "  e['_tag'],",
            '  maybe?.name,',
            "  maybe?.['_tag'],",
            '];',
          ),
        },
      ]),
      suggest(reportAt('underscoreTag', 7, 11), [
        {
          messageId: 'useName',
          output: lines(
            "import type { TaggedError } from '@better-effect/core';",
            "declare const e: TaggedError<'A'>;",
            "declare const maybe: TaggedError<'A'> | undefined;",
            'export const tags = [',
            "  e['_tag'],",
            '  maybe?._tag,',
            '  maybe?.name,',
            '];',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
  {
    name: "[no-underscore-tag] a write `entry._tag = 'Retry'` is reported with a suggestion too",
    code: lines(
      "type Entry = Record<'_tag' | 'name', string>;",
      'export function mark(entry: Entry): void {',
      "  entry._tag = 'Retry';",
      '}',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 3, 9), [
        {
          messageId: 'useName',
          output: lines(
            "type Entry = Record<'_tag' | 'name', string>;",
            'export function mark(entry: Entry): void {',
            "  entry.name = 'Retry';",
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] an object literal property is reported, no suggestion',
    code: lines(
      'declare const id: string;',
      "export const first = { _tag: 'NotFound', id };",
      "export const quoted = { '_tag': 'NotFound', id };",
    ),
    errors: [
      suggest(reportAt('underscoreTag', 2, 24), []),
      suggest(reportAt('underscoreTag', 3, 25), []),
    ],
    output: null,
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] an interface member, a type literal member and a class property are reported, no suggestion',
    code: lines(
      'export interface NotFound {',
      "  readonly _tag: 'NotFound';",
      '}',
      "export type Gone = { readonly _tag: 'Gone' };",
      'export class Offline {',
      "  readonly _tag = 'Offline' as const;",
      '}',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 2, 12), []),
      suggest(reportAt('underscoreTag', 4, 31), []),
      suggest(reportAt('underscoreTag', 6, 12), []),
    ],
    output: null,
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] option `ignoreTags` replaces the default list',
    code: lines(
      "import type { TaggedError } from '@better-effect/core';",
      "declare const o: TaggedError<'Some'>;",
      "export const stripe = { _tag: 'Stripe' };",
      "export const some = { _tag: 'Some' };",
      "export const same = o._tag === 'Some';",
    ),
    options: [{ ignoreTags: ['Stripe'] }],
    errors: [
      suggest(reportAt('underscoreTag', 4, 23), []),
      suggest(reportAt('underscoreTag', 5, 23), [
        {
          messageId: 'useName',
          output: lines(
            "import type { TaggedError } from '@better-effect/core';",
            "declare const o: TaggedError<'Some'>;",
            "export const stripe = { _tag: 'Stripe' };",
            "export const some = { _tag: 'Some' };",
            "export const same = o.name === 'Some';",
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:suggest @DL-58 @⚑LB-02
  {
    name: '[no-underscore-tag] same output in all hosts',
    code: lines(
      "import type { TaggedError } from '@better-effect/core';",
      "declare const failure: TaggedError<'Timeout'>;",
      'export function isTimeout(): boolean {',
      "  return failure._tag === 'Timeout';",
      '}',
    ),
    errors: [
      suggest(reportAt('underscoreTag', 4, 18), [
        {
          messageId: 'useName',
          output: lines(
            "import type { TaggedError } from '@better-effect/core';",
            "declare const failure: TaggedError<'Timeout'>;",
            'export function isTimeout(): boolean {',
            "  return failure.name === 'Timeout';",
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
];

runRuleCases(
  'no-underscore-tag',
  noUnderscoreTagRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-underscore-tag options', () => {
  // @rule:no-underscore-tag @phase3 @catalogue:new @fix:none @DL-58 @⚑LB-02
  it('[no-underscore-tag] the option schema accepts a string list', () => {
    expect(acceptsOptions('no-underscore-tag', noUnderscoreTagRule, [{}])).toBe(true);
    expect(
      acceptsOptions('no-underscore-tag', noUnderscoreTagRule, [
        { ignoreTags: ['Stripe', 'Retry'] },
      ]),
    ).toBe(true);
  });
  it('[no-underscore-tag] the option schema rejects anything else', () => {
    expect(acceptsOptions('no-underscore-tag', noUnderscoreTagRule, [{ ignoreTags: 'Some' }])).toBe(
      false,
    );
    expect(acceptsOptions('no-underscore-tag', noUnderscoreTagRule, [{ ignoreTags: [1] }])).toBe(
      false,
    );
    expect(acceptsOptions('no-underscore-tag', noUnderscoreTagRule, [{ unknown: true }])).toBe(
      false,
    );
  });
});
