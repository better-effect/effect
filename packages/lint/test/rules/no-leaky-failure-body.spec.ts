/*
# Feature: yagni-effect/no-leaky-failure-body (packages/lint, src/rules/no-leaky-failure-body.ts)

Task T-986 (lint backlog batch E, REPLAN-lint-backlog-2026-11-30). Catalogue row: #31 `no-leaky-failure-body` (QG-10 S-http; S-http-04, D-24, DL-05 recipes R-12 and R-13), severity warn, needs TYPES, fix none, engine L2 (ESLint with typescript-eslint and a project service; oxlint and rslint give plugin rules no program), letter S (strict only). Rule name in configs: `@better-effect/no-leaky-failure-body`. Unit tests are generated from this BDD description. ⚑ LB-10 (Q-P3-15 open): recipe recognition, the same as `no-unmapped-failure`.

In the `failures` map of an HTTP route recipe, a plain number (`DbError: 500`) is a shorthand that sends EVERY own field of the failure to the client as the response body (a tagged failure serialises as `{ tag, ...fields }`, D-24). When the failure carries an internal field (`cause`, `stack`, `sql`, `query`, `token`, `secret`, `password`), that field leaks. A mapper function that picks the public fields is the safe form. The rule reports a numeric entry whose failure type has such a field. No fix: only the author knows which fields are public.

Message id and text ("what is wrong. Fix: how"; `{{tag}}` and `{{field}}` are data):
- `leakyFailureBody`: "A numeric status shorthand sends every field of `{{tag}}`, which has the sensitive field `{{field}}`. Fix: write a mapper that picks the public fields." Reported on the entry (from its key to the end of its value). Data `{ tag, field }`. The catalogue row lists the field names in its text; T-991 writes the data form above.

Rule contract:
- Recipe call: recognised exactly as in `no-unmapped-failure` (callee named in `routeFunctions` or imported from a module under `recipeDirs`; ⚑ LB-10). Both options and their defaults are the same: `routeFunctions` default exported constant `DEFAULT_ROUTE_FUNCTIONS = ['opRoute', 'opHandler']`, `recipeDirs` default `DEFAULT_RECIPE_DIRS = ['airlocks']`; passing an option REPLACES its default. The recognition helper is imported from `src/rules/no-unmapped-failure/` (T-985 lands first).
- Judged: in a recipe call, the object-literal value of the property `failures` of an object-literal argument; in it each entry whose key is an identifier or string literal (not computed, not a spread) and whose value has the type `number` or a numeric literal type (a literal `500`, a constant, a call returning number). Mapper entries (functions) and any other value type are fine.
- The failure type of an entry: the op is the FIRST argument of the recipe call; its error type is the `E` of `Op<A, E, R>` taken through the type checker; for each member of that union, the member whose tag property (`FAILURE_TAG_KEYS` of the kit, currently `_tag`, one switch point for the rename DL-58) has a string literal type equal to the entry key is the failure of the entry. An entry whose key matches no member, or an op whose error type is `never`, `any` or `unknown`, is not judged.
- Sensitive field: a property of the member type whose name is in `sensitiveFields` AND that has at least one declaration outside the default library files (properties that exist only because the type extends the global `Error`, such as `stack`, `message` and `cause`, do not count; a type that redeclares `cause` itself does). When several fields match, the first one in the order of the `sensitiveFields` list is reported in the data.
- Option `sensitiveFields` (array of strings, default exported constant `DEFAULT_SENSITIVE_FIELDS = ['cause', 'stack', 'sql', 'query', 'token', 'secret', 'password']`): passing it REPLACES the default list. A non-array or non-string element is a configuration error.
- Without type information (`parserServices.program` missing: oxlint, rslint, ESLint without a project service) the rule returns no listeners: no report, no crash. Typed scenarios run in ESLint 10 with typescript-eslint. The sources below declare their own `opRoute` so each scenario is self-contained (fixture `test/fixtures/typed/recipe-http.ts` of T-900 is the shared minimal recipe).
- No fix, no suggestion, so no idempotency scenario.

How to read this file: each scenario is a gherkin block followed by a fenced `ts` block (source). Positions are 1-based line:column of the reported entry. `@typed` scenarios need type information. The failure interfaces carry the tag in `_tag` (the kit constant decides which key counts).

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-leaky-failure-body` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And type information is available (ESLint 10 with typescript-eslint) unless a scenario says otherwise
  And options are empty unless a scenario says otherwise
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04 @D-24 @⚑LB-10
Scenario: typed: a numeric entry for a failure with a `sql` field is reported
  Given the source below
  When the rule runs
  Then it reports `leakyFailureBody` at 6:32 covering "DbError: 500" with data tag `DbError`, field `sql`
  And it does not report `NotFound: 404`
  And it offers no fix and no suggestion
```
```ts
import type { Op } from '@better-effect/core';
interface DbError { readonly _tag: 'DbError'; readonly sql: string; readonly id: string }
interface NotFound { readonly _tag: 'NotFound'; readonly id: string }
declare const getUser: Op<string, DbError | NotFound>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(getUser, { failures: { DbError: 500, NotFound: 404 } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04 @D-24
Scenario: typed: a string-literal key is matched like an identifier key
  Given the source below
  When the rule runs
  Then it reports `leakyFailureBody` at 5:29 covering "'DbError': 500" with data tag `DbError`, field `sql`
```
```ts
import type { Op } from '@better-effect/core';
interface DbError { readonly _tag: 'DbError'; readonly sql: string }
declare const load: Op<string, DbError>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(load, { failures: { 'DbError': 500 } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: typed: a number-typed constant counts as the shorthand
  Given the source below
  When the rule runs
  Then it reports `leakyFailureBody` at 6:29 covering "DbError: SERVER_ERROR"
```
```ts
import type { Op } from '@better-effect/core';
interface DbError { readonly _tag: 'DbError'; readonly query: string }
declare const save: Op<string, DbError>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
declare const SERVER_ERROR: number;
opRoute(save, { failures: { DbError: SERVER_ERROR } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: typed: with several sensitive fields the first of the option list is named in the data
  Given the source below
  When the rule runs
  Then it reports `leakyFailureBody` at 5:30 covering "AuthError: 401" with data tag `AuthError`, field `token`
```
```ts
import type { Op } from '@better-effect/core';
interface AuthError { readonly _tag: 'AuthError'; readonly password: string; readonly token: string }
declare const login: Op<string, AuthError>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(login, { failures: { AuthError: 401 } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: typed: a field that the failure type redeclares from `Error` counts
  Given the source below
  When the rule runs
  Then it reports `leakyFailureBody` at 5:29 covering "Wrapped: 502" with data tag `Wrapped`, field `cause`
```
```ts
import type { Op } from '@better-effect/core';
interface Wrapped extends Error { readonly _tag: 'Wrapped'; readonly cause: unknown }
declare const call: Op<string, Wrapped>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(call, { failures: { Wrapped: 502 } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: typed valid: fields that exist only through the global `Error` do not count
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { Op } from '@better-effect/core';
interface Plain extends Error { readonly _tag: 'Plain'; readonly id: string }
declare const plain: Op<string, Plain>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(plain, { failures: { Plain: 500 } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: typed valid: a mapper entry picks the public fields
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { Op } from '@better-effect/core';
interface DbError { readonly _tag: 'DbError'; readonly sql: string; readonly id: string }
declare const getUser2: Op<string, DbError>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(getUser2, { failures: { DbError: (e: DbError) => ({ status: 500, body: { id: e.id } }) } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: typed valid: a numeric entry for a failure without sensitive fields
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { Op } from '@better-effect/core';
interface NotFound { readonly _tag: 'NotFound'; readonly id: string }
declare const getUser3: Op<string, NotFound>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(getUser3, { failures: { NotFound: 404 } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: typed exceptional: the option `sensitiveFields` replaces the list and changes the verdict
  Given the option `sensitiveFields: ['id']`
  And the source below
  When the rule runs
  Then it reports `leakyFailureBody` at 6:33 covering "Missing: 404" with data tag `Missing`, field `id`
  And it does not report `Broken: 500`, whose `sql` field is no longer on the list
```
```ts
import type { Op } from '@better-effect/core';
interface Missing { readonly _tag: 'Missing'; readonly id: string }
interface Broken { readonly _tag: 'Broken'; readonly sql: string }
declare const fetchOne: Op<string, Missing | Broken>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(fetchOne, { failures: { Missing: 404, Broken: 500 } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: typed valid: with the default list an `id` field is public
  Given no options
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { Op } from '@better-effect/core';
interface Missing { readonly _tag: 'Missing'; readonly id: string }
declare const fetchTwo: Op<string, Missing>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(fetchTwo, { failures: { Missing: 404 } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04 @⚑LB-10
Scenario: typed: a function imported from an `airlocks` directory is a recipe call
  Given the source below
  When the rule runs
  Then it reports `leakyFailureBody` at 6:32 covering "DbError: 500"
  And the same shape given to a function from `./other/http.ts` is not reported
```
```ts
import type { Op } from '@better-effect/core';
import { makeRoute } from './airlocks/http.ts';
import { makeOther } from './other/http.ts';
interface DbError { readonly _tag: 'DbError'; readonly sql: string }
declare const store: Op<string, DbError>;
makeRoute(store, { failures: { DbError: 500 } });
makeOther(store, { failures: { DbError: 500 } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: typed valid: an unrelated call, an entry whose key is not a tag of the op, and an `any` op
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { Op } from '@better-effect/core';
interface DbError { readonly _tag: 'DbError'; readonly sql: string }
declare const store2: Op<string, DbError>;
declare const anyOp: any;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
declare function unrelated(op: unknown, options: { readonly failures: unknown }): void;
unrelated(store2, { failures: { DbError: 500 } });
opRoute(store2, { failures: { Teapot: 418 } });
opRoute(anyOp, { failures: { DbError: 500 } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: typed exceptional: computed keys, spreads and a `failures` value that is not an object literal are not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { Op } from '@better-effect/core';
interface DbError { readonly _tag: 'DbError'; readonly sql: string }
declare const store3: Op<string, DbError>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
declare const shared: { readonly DbError: number };
declare const key: 'DbError';
opRoute(store3, { failures: { [key]: 500 } });
opRoute(store3, { failures: { ...shared } });
opRoute(store3, { failures: shared });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: exceptional, no type information: nothing is reported and nothing crashes
  Given the host has no program (oxlint, rslint, or ESLint without a project service)
  And the source below, which differs from the first scenario
  When the rule runs
  Then it reports nothing
  And it does not crash
```
```ts
import type { Op } from '@better-effect/core';
interface Exploded { readonly _tag: 'Exploded'; readonly stack: string; readonly secret: string }
declare const boom: Op<string, Exploded>;
declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;
opRoute(boom, { failures: { Exploded: 500 } });
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: invalid options are configuration errors
  Given the option objects `{ sensitiveFields: 'sql' }`, `{ sensitiveFields: [1] }`, `{ routeFunctions: 'opRoute' }` and `{ unknown: [] }`
  When the options are checked against the rule schema
  Then each of them is rejected
  And `{}`, `{ sensitiveFields: ['sql'] }`, `{ routeFunctions: ['opRoute'] }` and `{ recipeDirs: ['airlocks'] }` are accepted
```
```ts
export const optionExamples = [{}, { sensitiveFields: ['sql'] }, { routeFunctions: ['opRoute'] }, { recipeDirs: ['airlocks'] }];
```

```gherkin
@rule:no-leaky-failure-body @phase3 @catalogue:31 @fix:none @typed @QG-10 @S-http-04
Scenario: typed host parity: the typed host reports, untyped hosts stay silent
  Given a source that differs from the earlier scenarios
  When the rule runs in ESLint 10 with type information and, without it, in oxlint and rslint
  Then the typed host reports `leakyFailureBody` at 5:30 covering "Crashed: 500" with the same message text
  And oxlint and rslint report nothing
```
```ts
import type { Op } from '@better-effect/core';
interface Crashed { readonly _tag: 'Crashed'; readonly cause: unknown; readonly code: number }
declare const run: Op<string, Crashed>;
declare function opHandler(op: unknown, options: { readonly failures: unknown }): void;
opHandler(run, { failures: { Crashed: 500 } });
```

```gherkin
Scenario: typed: a bracketed `failures` key is judged like the plain key (T-1286, kit-computed-keys.feature.md)
  Given opRoute(load, { ['failures']: { DbError: 500 } }) with a DbError that has a `sql` field
  Then it reports `leakyFailureBody` covering "DbError: 500" with data tag `DbError`, field `sql`
```
Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noLeakyFailureBodyRule } from '../../src/rules/no-leaky-failure-body.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'no-leaky-failure-body';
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
    name: '[no-leaky-failure-body] typed valid: fields that exist only through the global `Error` do not count',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface Plain extends Error { readonly _tag: 'Plain'; readonly id: string }",
      'declare const plain: Op<string, Plain>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(plain, { failures: { Plain: 500 } });',
    ),
  },
  {
    name: '[no-leaky-failure-body] typed valid: a mapper entry picks the public fields',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string; readonly id: string }",
      'declare const getUser2: Op<string, DbError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(getUser2, { failures: { DbError: (e: DbError) => ({ status: 500, body: { id: e.id } }) } });',
    ),
  },
  {
    name: '[no-leaky-failure-body] typed valid: a numeric entry for a failure without sensitive fields',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound'; readonly id: string }",
      'declare const getUser3: Op<string, NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(getUser3, { failures: { NotFound: 404 } });',
    ),
  },
  {
    name: '[no-leaky-failure-body] typed valid: with the default list an `id` field is public',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface Missing { readonly _tag: 'Missing'; readonly id: string }",
      'declare const fetchTwo: Op<string, Missing>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(fetchTwo, { failures: { Missing: 404 } });',
    ),
  },
  {
    name: '[no-leaky-failure-body] typed valid: an unrelated call, an entry whose key is not a tag of the op, and an `any` op',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string }",
      'declare const store2: Op<string, DbError>;',
      'declare const anyOp: any;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare function unrelated(op: unknown, options: { readonly failures: unknown }): void;',
      'unrelated(store2, { failures: { DbError: 500 } });',
      'opRoute(store2, { failures: { Teapot: 418 } });',
      'opRoute(anyOp, { failures: { DbError: 500 } });',
    ),
  },
  {
    name: '[no-leaky-failure-body] typed exceptional: computed keys, spreads and a `failures` value that is not an object literal are not judged',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string }",
      'declare const store3: Op<string, DbError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare const shared: { readonly DbError: number };',
      "declare const key: 'DbError';",
      'opRoute(store3, { failures: { [key]: 500 } });',
      'opRoute(store3, { failures: { ...shared } });',
      'opRoute(store3, { failures: shared });',
    ),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    'typed: a bracketed `failures` key is judged like the plain key',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string }",
      'declare const load: Op<string, DbError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      "opRoute(load, { ['failures']: { DbError: 500 } });",
    ),
    [at('leakyFailureBody', 5, 33, 'DbError: 500', { tag: 'DbError', field: 'sql' })],
    null,
    {},
  ),
  invalid1(
    'typed: a numeric entry for a failure with a `sql` field is reported',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string; readonly id: string }",
      "interface NotFound { readonly _tag: 'NotFound'; readonly id: string }",
      'declare const getUser: Op<string, DbError | NotFound>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(getUser, { failures: { DbError: 500, NotFound: 404 } });',
    ),
    [at('leakyFailureBody', 6, 32, 'DbError: 500', { tag: 'DbError', field: 'sql' })],
    null,
    {},
  ),
  invalid1(
    'typed: a string-literal key is matched like an identifier key',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string }",
      'declare const load: Op<string, DbError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      "opRoute(load, { failures: { 'DbError': 500 } });",
    ),
    [at('leakyFailureBody', 5, 29, "'DbError': 500", { tag: 'DbError', field: 'sql' })],
    null,
    {},
  ),
  invalid1(
    'typed: a number-typed constant counts as the shorthand',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly query: string }",
      'declare const save: Op<string, DbError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare const SERVER_ERROR: number;',
      'opRoute(save, { failures: { DbError: SERVER_ERROR } });',
    ),
    [at('leakyFailureBody', 6, 29, 'DbError: SERVER_ERROR', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed: with several sensitive fields the first of the option list is named in the data',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface AuthError { readonly _tag: 'AuthError'; readonly password: string; readonly token: string }",
      'declare const login: Op<string, AuthError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(login, { failures: { AuthError: 401 } });',
    ),
    [at('leakyFailureBody', 5, 30, 'AuthError: 401', { tag: 'AuthError', field: 'token' })],
    null,
    {},
  ),
  invalid1(
    'typed: a field that the failure type redeclares from `Error` counts',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface Wrapped extends Error { readonly _tag: 'Wrapped'; readonly cause: unknown }",
      'declare const call: Op<string, Wrapped>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(call, { failures: { Wrapped: 502 } });',
    ),
    [at('leakyFailureBody', 5, 29, 'Wrapped: 502', { tag: 'Wrapped', field: 'cause' })],
    null,
    {},
  ),
  invalid1(
    'typed exceptional: the option `sensitiveFields` replaces the list and changes the verdict',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface Missing { readonly _tag: 'Missing'; readonly id: string }",
      "interface Broken { readonly _tag: 'Broken'; readonly sql: string }",
      'declare const fetchOne: Op<string, Missing | Broken>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(fetchOne, { failures: { Missing: 404, Broken: 500 } });',
    ),
    [at('leakyFailureBody', 6, 33, 'Missing: 404', { tag: 'Missing', field: 'id' })],
    null,
    { options: [{ sensitiveFields: ['id'] }] },
  ),
  invalid1(
    'typed: a function imported from an `airlocks` directory is a recipe call',
    lines(
      "import type { Op } from '@better-effect/core';",
      "import { makeRoute } from './airlocks/http.ts';",
      "import { makeOther } from './other/http.ts';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string }",
      'declare const store: Op<string, DbError>;',
      'makeRoute(store, { failures: { DbError: 500 } });',
      'makeOther(store, { failures: { DbError: 500 } });',
    ),
    [at('leakyFailureBody', 6, 32, 'DbError: 500', undefined)],
    null,
    {},
  ),
  invalid1(
    'typed host parity: the typed host reports, untyped hosts stay silent',
    lines(
      "import type { Op } from '@better-effect/core';",
      "interface Crashed { readonly _tag: 'Crashed'; readonly cause: unknown; readonly code: number }",
      'declare const run: Op<string, Crashed>;',
      'declare function opHandler(op: unknown, options: { readonly failures: unknown }): void;',
      'opHandler(run, { failures: { Crashed: 500 } });',
    ),
    [at('leakyFailureBody', 5, 30, 'Crashed: 500', undefined)],
    null,
    {},
  ),
];

// Type information: the typed table runs in ESLint only (projectService against test/fixtures/typed).
runRuleCases(NAME, noLeakyFailureBodyRule, { valid, invalid }, { hosts: ['eslint'], typed: true });

// Without a program (oxlint, ESLint without a project service) the rule must stay silent and must not crash.
const untyped: ValidCase[] = [
  {
    name: '[no-leaky-failure-body] exceptional, no type information: nothing is reported and nothing crashes',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface Exploded { readonly _tag: 'Exploded'; readonly stack: string; readonly secret: string }",
      'declare const boom: Op<string, Exploded>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(boom, { failures: { Exploded: 500 } });',
    ),
  },
  {
    name: '[no-leaky-failure-body] typed host parity: the typed host reports, untyped hosts stay silent (untyped hosts stay silent)',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface Crashed { readonly _tag: 'Crashed'; readonly cause: unknown; readonly code: number }",
      'declare const run: Op<string, Crashed>;',
      'declare function opHandler(op: unknown, options: { readonly failures: unknown }): void;',
      'opHandler(run, { failures: { Crashed: 500 } });',
    ),
  },
];

runRuleCases(
  NAME,
  noLeakyFailureBodyRule,
  { valid: untyped, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-leaky-failure-body options', () => {
  it('[no-leaky-failure-body] invalid options are configuration errors', () => {
    for (const accepted of [
      {},
      { sensitiveFields: ['sql'] },
      { routeFunctions: ['opRoute'] },
      { recipeDirs: ['airlocks'] },
    ]) {
      expect(acceptsOptions(NAME, noLeakyFailureBodyRule, [accepted])).toBe(true);
    }
    for (const rejected of [
      { sensitiveFields: 'sql' },
      { sensitiveFields: [1] },
      { routeFunctions: 'opRoute' },
      { unknown: [] },
    ] as unknown[]) {
      expect(acceptsOptions(NAME, noLeakyFailureBodyRule, [rejected])).toBe(false);
    }
  });
});
