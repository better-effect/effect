/*
# Feature: yagni-effect/no-unmapped-failure (packages/lint, src/rules/no-unmapped-failure.ts)

Task T-984 (lint backlog batch E, REPLAN-lint-backlog-2026-11-30). Catalogue row: #30 `no-unmapped-failure` (QG-10 G1; S-http-05, D-54, DL-05 recipes), severity error, needs TYPES, fix none, engine L2 (ESLint with typescript-eslint and a project service; oxlint and rslint give plugin rules no program), letter R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/no-unmapped-failure`. Unit tests are generated from this BDD description. ⚑ LB-10 (Q-P3-15 open): how a route recipe is recognised.

Since DL-05 the failure-to-status map lives in user-owned recipe code (the HTTP and RPC route recipes, `opRoute` and `opHandler`). Its type has one entry per failure tag of the op, and the compiler checks that. A widened value (`as any`, `Record<string, number>`, an index signature, a spread of an `any` value) switches that check off silently. The rule reports the widened `failures` property. No fix: removing the cast may reveal missing entries only the author can write.

Message id and text ("what is wrong. Fix: how"):
- `widenedFailures`: "`failures` was widened (`as any`, `Record<string, ...>`), which switches off the one-entry-per-tag check. Fix: remove the cast and add the missing tag entry." Reported on the `failures` property (from the key to the end of its value; for a shorthand property the identifier).

Rule contract:
- Recipe call (⚑ LB-10, Q-P3-15 open: the candidate "type-only helper exported by core" does not exist yet, so recognition is by name and location, and the defaults are options so a decision changes a default, not the rule): a call expression whose callee is (a) an identifier or the final property of a member expression named in `routeFunctions`, or (b) an identifier imported from a module whose specifier has a path segment equal to one of `recipeDirs` (`./airlocks/http.ts`, `../airlocks/rpc`, `@app/airlocks/http`).
- Judged: every object-literal argument of a recipe call; in it the property named `failures` (identifier or string-literal key, also shorthand). The property is reported when its value has, by the type checker: the type `any`; or a string index signature (`Record<string, X>`, `{ [tag: string]: X }`). This covers `x as any`, `x as Record<string, number>`, a variable declared with such a type, and an object literal with a spread of an `any` value (`{ NotFound: 404, ...loose }` has type `any`).
- Not judged: a `failures` property of an object that is not an argument of a recipe call; a recipe call with no `failures`; an argument that is not an object literal; a value whose type is a precise object type (`{ NotFound: 404 }`, `{ NotFound: 404 } as const`, a precise assertion `as { NotFound: number }`).
- Option `routeFunctions` (array of strings, default exported constant `DEFAULT_ROUTE_FUNCTIONS = ['opRoute', 'opHandler']`): passing it REPLACES the default. Option `recipeDirs` (array of strings, default exported constant `DEFAULT_RECIPE_DIRS = ['airlocks']`): passing it REPLACES the default. A non-array or non-string element is a configuration error.
- Without type information (`parserServices.program` missing: oxlint, rslint, ESLint without a project service) the rule returns no listeners: no report, no crash. Typed scenarios run in ESLint 10 with typescript-eslint; fixture `test/fixtures/typed/recipe-http.ts` (added by T-900) holds a minimal `opRoute`, the sources below declare their own so each scenario is self-contained.
- Recognition code is shared by T-985 and T-987 through a helper inside `src/rules/no-unmapped-failure/` (T-987 imports it; T-985 lands first). Idempotency does not apply (no fix).

How to read this file: each scenario is a gherkin block followed by a fenced `ts` block (source). Positions are 1-based line:column of the reported property. `@typed` scenarios need type information. Sources carry their own declarations.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-unmapped-failure` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And type information is available (ESLint 10 with typescript-eslint) unless a scenario says otherwise
  And options are empty unless a scenario says otherwise
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05 @D-54 @⚑LB-10
Scenario: typed: `failures: {} as any` is reported
  Given the source below
  When the rule runs
  Then it reports `widenedFailures` at 6:20 covering "failures: {} as any"
  And it offers no fix and no suggestion
```
```ts
import type { Op } from '@better-effect/core';
interface NotFound { readonly _tag: 'NotFound' }
interface Forbidden { readonly _tag: 'Forbidden' }
declare const getUser: Op<string, NotFound | Forbidden>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(getUser, { failures: {} as any });
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05 @D-54
Scenario: typed: a `Record<string, number>` assertion is reported
  Given the source below
  When the rule runs
  Then it reports `widenedFailures` at 6:21 covering "failures: { NotFound: 404"
```
```ts
import type { Op } from '@better-effect/core';
interface NotFound { readonly _tag: 'NotFound' }
interface Forbidden { readonly _tag: 'Forbidden' }
declare const getUser2: Op<string, NotFound | Forbidden>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(getUser2, { failures: { NotFound: 404, Forbidden: 403 } as Record<string, number> });
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05
Scenario: typed: a shorthand property whose variable is a `Record` is reported
  Given the source below
  When the rule runs
  Then it reports `widenedFailures` at 6:21 covering "failures }"
```
```ts
import type { Op } from '@better-effect/core';
interface NotFound { readonly _tag: 'NotFound' }
declare const getUser3: Op<string, NotFound>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
declare const failures: Record<string, number>;
opRoute(getUser3, { failures });
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05
Scenario: typed: a variable with a string index signature is reported
  Given the source below
  When the rule runs
  Then it reports `widenedFailures` at 6:21 covering "failures: table"
```
```ts
import type { Op } from '@better-effect/core';
interface NotFound { readonly _tag: 'NotFound' }
declare const getUser4: Op<string, NotFound>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
declare const table: { [tag: string]: number };
opRoute(getUser4, { failures: table });
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05
Scenario: typed: a spread of an `any` value makes the whole record `any` and is reported
  Given the source below
  When the rule runs
  Then it reports `widenedFailures` at 6:21 covering "failures: { NotFound: 404, ...loose }"
```
```ts
import type { Op } from '@better-effect/core';
interface NotFound { readonly _tag: 'NotFound' }
declare const getUser5: Op<string, NotFound>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
declare const loose: any;
opRoute(getUser5, { failures: { NotFound: 404, ...loose } });
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05
Scenario: typed: a member call whose property is a route function name is recognised
  Given the source below
  When the rule runs
  Then it reports `widenedFailures` at 5:31 covering "failures: {} as any"
```
```ts
import type { Op } from '@better-effect/core';
interface NotFound { readonly _tag: 'NotFound' }
declare const getUser6: Op<string, NotFound>;
declare const recipes: { opHandler(op: unknown, options: { readonly failures: unknown }): void };
recipes.opHandler(getUser6, { failures: {} as any });
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05 @⚑LB-10
Scenario: typed: a function imported from an `airlocks` directory is a recipe call
  Given the source below
  When the rule runs
  Then it reports `widenedFailures` at 6:23 covering "failures: {} as any"
  And only the call of the function imported from `./airlocks/http.ts` is reported
```
```ts
import type { Op } from '@better-effect/core';
import { makeRoute } from './airlocks/http.ts';
import { makeOther } from './other/http.ts';
interface NotFound { readonly _tag: 'NotFound' }
declare const getUser7: Op<string, NotFound>;
makeRoute(getUser7, { failures: {} as any });
makeOther(getUser7, { failures: {} as any });
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05 @⚑LB-10
Scenario: typed: the option `routeFunctions` replaces the default names
  Given the option `routeFunctions: ['defineRoute']`
  And the source below
  When the rule runs
  Then it reports `widenedFailures` at 6:25 covering "failures: {} as any" for `defineRoute`
  And it does not report the same shape given to `opRoute`
```
```ts
import type { Op } from '@better-effect/core';
interface NotFound { readonly _tag: 'NotFound' }
declare const getUser8: Op<string, NotFound>;
declare function defineRoute(op: unknown, options: { readonly failures: unknown }): void;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
defineRoute(getUser8, { failures: {} as any });
opRoute(getUser8, { failures: {} as any });
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05 @⚑LB-10
Scenario: typed: the option `recipeDirs` replaces the default directory
  Given the option `recipeDirs: ['recipes']`
  And the source below
  When the rule runs
  Then it reports `widenedFailures` at 6:25 covering "failures: {} as any" for the function from `./recipes/http.ts`
  And it does not report the function from `./airlocks/http.ts`
```
```ts
import type { Op } from '@better-effect/core';
import { fromRecipes } from './recipes/http.ts';
import { fromAirlocks } from './airlocks/http.ts';
interface NotFound { readonly _tag: 'NotFound' }
declare const getUser9: Op<string, NotFound>;
fromRecipes(getUser9, { failures: {} as any });
fromAirlocks(getUser9, { failures: {} as any });
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05
Scenario: typed valid: a precise record, `as const`, a precise assertion and a typed constant
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { Op } from '@better-effect/core';
interface NotFound { readonly _tag: 'NotFound' }
interface Forbidden { readonly _tag: 'Forbidden' }
declare const getUser10: Op<string, NotFound | Forbidden>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
const statuses = { NotFound: 404, Forbidden: 403 };
opRoute(getUser10, { failures: { NotFound: 404, Forbidden: 403 } });
opRoute(getUser10, { failures: { NotFound: 404, Forbidden: 403 } as const });
opRoute(getUser10, { failures: { NotFound: 404, Forbidden: 403 } as { NotFound: number; Forbidden: number } });
opRoute(getUser10, { failures: statuses });
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05
Scenario: typed valid: `failures` on an unrelated call and a recipe call without `failures`
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { Op } from '@better-effect/core';
interface NotFound { readonly _tag: 'NotFound' }
declare const getUser11: Op<string, NotFound>;
declare function opRoute(op: unknown, options: { readonly other?: unknown }): void;
declare function unrelated(op: unknown, options: { readonly failures: unknown }): void;
unrelated(getUser11, { failures: {} as any });
opRoute(getUser11, { other: {} as any });
opRoute(getUser11, {});
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05
Scenario: typed exceptional: an argument that is not an object literal is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { Op } from '@better-effect/core';
interface NotFound { readonly _tag: 'NotFound' }
declare const getUser12: Op<string, NotFound>;
declare function opRoute(op: unknown, options: unknown): void;
declare const options: { readonly failures: any };
opRoute(getUser12, options);
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05
Scenario: exceptional, no type information: nothing is reported and nothing crashes
  Given the host has no program (oxlint, rslint, or ESLint without a project service)
  And the source below, which differs from the first scenario
  When the rule runs
  Then it reports nothing
  And it does not crash
```
```ts
import type { Op } from '@better-effect/core';
interface Teapot { readonly _tag: 'Teapot' }
declare const brew: Op<string, Teapot>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(brew, { failures: {} as any });
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05
Scenario: invalid options are configuration errors
  Given the option objects `{ routeFunctions: 'opRoute' }`, `{ recipeDirs: [1] }` and `{ unknown: [] }`
  When the options are checked against the rule schema
  Then each of them is rejected
  And `{}`, `{ routeFunctions: ['opRoute'] }` and `{ recipeDirs: ['airlocks'] }` are accepted
```
```ts
export const optionExamples = [{}, { routeFunctions: ['opRoute'] }, { recipeDirs: ['airlocks'] }];
```

```gherkin
@rule:no-unmapped-failure @phase3 @catalogue:30 @fix:none @typed @QG-10 @S-http-05
Scenario: typed host parity: the typed host reports, untyped hosts stay silent
  Given a source that differs from the earlier scenarios
  When the rule runs in ESLint 10 with type information and, without it, in oxlint and rslint
  Then the typed host reports `widenedFailures` at 5:19 covering "failures: {} as any" with the same message text
  And oxlint and rslint report nothing
```
```ts
import type { Op } from '@better-effect/core';
interface Gone { readonly _tag: 'Gone' }
declare const retire: Op<string, Gone>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(retire, { failures: {} as any });
```

```gherkin
Scenario: typed: a bracketed `failures` key is judged like the plain key (T-1286, kit-computed-keys.feature.md)
  Given opRoute(getUser, { ['failures']: {} as any }) then it reports `widenedFailures` at 5:20 covering "['failures']: {} as any"
```
Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnmappedFailureRule } from '../../src/rules/no-unmapped-failure.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'no-unmapped-failure';
const lines = (...rows: string[]): string => rows.join('\n');

/** One expected report; `covering` is the text the feature says the report starts at. */
interface Hit {
  readonly report: ExpectedReport;
  readonly covering: string;
}

interface HitSuggestion {
  readonly messageId: string;
  readonly output: string;
  readonly data?: Record<string, unknown>;
}

function at(
  messageId: string,
  line: number,
  column: number,
  covering: string,
  data?: Record<string, unknown>,
  suggestion?: HitSuggestion,
): Hit {
  return {
    covering,
    report: {
      messageId,
      line,
      column,
      ...(data === undefined ? {} : { data }),
      ...(suggestion === undefined ? {} : { suggestions: [suggestion] }),
    },
  };
}

function invalid1(
  title: string,
  code: string,
  hits: readonly Hit[],
  output: string | null,
  extra: { options?: unknown[]; filename?: string } = {},
): InvalidCase {
  const rows = code.split('\n');
  for (const hit of hits) {
    const { line, column } = hit.report;
    const row = rows[(line ?? 1) - 1] ?? '';
    if (!row.startsWith(hit.covering, (column ?? 1) - 1))
      throw new Error(
        `bad position ${String(line)}:${String(column)} "${hit.covering}" in ${title}`,
      );
  }
  return {
    name: `[${NAME}] ${title}`,
    code,
    errors: hits.map((hit) => hit.report),
    output,
    ...(extra.options === undefined ? {} : { options: extra.options }),
    ...(extra.filename === undefined ? {} : { filename: extra.filename }),
  };
}

const valid: ValidCase[] = [
  {
    name: '[no-unmapped-failure] typed valid: a precise record, `as const`, a precise assertion and a typed constant',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      "interface Forbidden { readonly _tag: 'Forbidden' }",
      'declare const getUser10: Op<string, NotFound | Forbidden>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'const statuses = { NotFound: 404, Forbidden: 403 };',
      'opRoute(getUser10, { failures: { NotFound: 404, Forbidden: 403 } });',
      'opRoute(getUser10, { failures: { NotFound: 404, Forbidden: 403 } as const });',
      'opRoute(getUser10, { failures: { NotFound: 404, Forbidden: 403 } as { NotFound: number; Forbidden: number } });',
      'opRoute(getUser10, { failures: statuses });',
    ),
  },
  {
    name: '[no-unmapped-failure] typed valid: `failures` on an unrelated call and a recipe call without `failures`',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser11: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly other?: unknown }): void;',
      'declare function unrelated(op: unknown, options: { readonly failures: unknown }): void;',
      'unrelated(getUser11, { failures: {} as any });',
      'opRoute(getUser11, { other: {} as any });',
      'opRoute(getUser11, {});',
    ),
  },
  {
    name: '[no-unmapped-failure] typed exceptional: an argument that is not an object literal is not judged',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser12: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: unknown): void;',
      'declare const options: { readonly failures: any };',
      'opRoute(getUser12, options);',
    ),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    'typed: a bracketed `failures` key is judged like the plain key',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      "opRoute(getUser, { ['failures']: {} as any });",
    ),
    [at('widenedFailures', 5, 20, "['failures']: {} as any", undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: `failures: {} as any` is reported',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      "interface Forbidden { readonly _tag: 'Forbidden' }",
      'declare const getUser: Op<string, NotFound | Forbidden>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(getUser, { failures: {} as any });',
    ),
    [at('widenedFailures', 6, 20, 'failures: {} as any', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: a `Record<string, number>` assertion is reported',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      "interface Forbidden { readonly _tag: 'Forbidden' }",
      'declare const getUser2: Op<string, NotFound | Forbidden>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(getUser2, { failures: { NotFound: 404, Forbidden: 403 } as Record<string, number> });',
    ),
    [at('widenedFailures', 6, 21, 'failures: { NotFound: 404', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: a shorthand property whose variable is a `Record` is reported',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser3: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare const failures: Record<string, number>;',
      'opRoute(getUser3, { failures });',
    ),
    [at('widenedFailures', 6, 21, 'failures }', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: a variable with a string index signature is reported',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser4: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare const table: { [tag: string]: number };',
      'opRoute(getUser4, { failures: table });',
    ),
    [at('widenedFailures', 6, 21, 'failures: table', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: a spread of an `any` value makes the whole record `any` and is reported',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser5: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare const loose: any;',
      'opRoute(getUser5, { failures: { NotFound: 404, ...loose } });',
    ),
    [at('widenedFailures', 6, 21, 'failures: { NotFound: 404, ...loose }', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: a member call whose property is a route function name is recognised',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser6: Op<string, NotFound>;',
      'declare const recipes: { opHandler(op: unknown, options: { readonly failures: unknown }): void };',
      'recipes.opHandler(getUser6, { failures: {} as any });',
    ),
    [at('widenedFailures', 5, 31, 'failures: {} as any', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: a function imported from an `airlocks` directory is a recipe call',
    lines(
      "import type { Op } from '@better-effect/core';",
      "import { makeRoute } from './airlocks/http.ts';",
      "import { makeOther } from './other/http.ts';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser7: Op<string, NotFound>;',
      'makeRoute(getUser7, { failures: {} as any });',
      'makeOther(getUser7, { failures: {} as any });',
    ),
    [at('widenedFailures', 6, 23, 'failures: {} as any', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: the option `routeFunctions` replaces the default names',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser8: Op<string, NotFound>;',
      'declare function defineRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'defineRoute(getUser8, { failures: {} as any });',
      'opRoute(getUser8, { failures: {} as any });',
    ),
    [at('widenedFailures', 6, 25, 'failures: {} as any', undefined)],
    null,
    { options: [{ routeFunctions: ['defineRoute'] }] },
  ),
  invalid1(
    'typed: the option `recipeDirs` replaces the default directory',
    lines(
      "import type { Op } from '@better-effect/core';",
      "import { fromRecipes } from './recipes/http.ts';",
      "import { fromAirlocks } from './airlocks/http.ts';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser9: Op<string, NotFound>;',
      'fromRecipes(getUser9, { failures: {} as any });',
      'fromAirlocks(getUser9, { failures: {} as any });',
    ),
    [at('widenedFailures', 6, 25, 'failures: {} as any', undefined)],
    null,
    { options: [{ recipeDirs: ['recipes'] }] },
  ),
  invalid1(
    'typed host parity: the typed host reports, untyped hosts stay silent',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface Gone { readonly _tag: 'Gone' }",
      'declare const retire: Op<string, Gone>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(retire, { failures: {} as any });',
    ),
    [at('widenedFailures', 5, 19, 'failures: {} as any', undefined)],
    null,
    {},
  ),
];

// Type information: the typed table runs in ESLint only (projectService against test/fixtures/typed).
runRuleCases(NAME, noUnmappedFailureRule, { valid, invalid }, { hosts: ['eslint'], typed: true });

// Without a program (oxlint, ESLint without a project service) the rule must stay silent and must not crash.
const untyped: ValidCase[] = [
  {
    name: '[no-unmapped-failure] exceptional, no type information: nothing is reported and nothing crashes',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface Teapot { readonly _tag: 'Teapot' }",
      'declare const brew: Op<string, Teapot>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(brew, { failures: {} as any });',
    ),
  },
  {
    name: '[no-unmapped-failure] typed host parity: the typed host reports, untyped hosts stay silent (untyped hosts stay silent)',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface Gone { readonly _tag: 'Gone' }",
      'declare const retire: Op<string, Gone>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(retire, { failures: {} as any });',
    ),
  },
];

runRuleCases(
  NAME,
  noUnmappedFailureRule,
  { valid: untyped, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-unmapped-failure options', () => {
  it('[no-unmapped-failure] invalid options are configuration errors', () => {
    for (const accepted of [{}, { routeFunctions: ['opRoute'] }, { recipeDirs: ['airlocks'] }]) {
      expect(acceptsOptions(NAME, noUnmappedFailureRule, [accepted])).toBe(true);
    }
    for (const rejected of [
      { routeFunctions: 'opRoute' },
      { recipeDirs: [1] },
      { unknown: [] },
    ] as unknown[]) {
      expect(acceptsOptions(NAME, noUnmappedFailureRule, [rejected])).toBe(false);
    }
  });
});
