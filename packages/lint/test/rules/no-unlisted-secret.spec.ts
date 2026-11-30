/*
# Feature: yagni-effect/no-unlisted-secret (packages/lint, src/rules/no-unlisted-secret.ts)

Task T-972 (lint backlog batch E, REPLAN-lint-backlog-2026-11-30). Catalogue row: #28 `no-unlisted-secret` (QG-10 S-config; S-config-19, Q-API-config-02, BP-04 of config), severity warn, needs syntax, fix suggestion, engine L1, letter S (strict only). Rule name in configs: `@better-effect/no-unlisted-secret`. Unit tests are generated from this BDD description.

A secret in a config schema is marked twice: the schema wraps the value (`secret(schema)`, or `redacted(...)` inside a transform) so it never prints, and the `secrets` option of `config(schema, source, { secrets })` lists its path so validation issues at that path get a fixed text instead of the validator's own message, which may echo the input. The rule reports a wrapped secret whose path is not listed, and offers an editor suggestion that lists it. There is no autofix: the path is derived from syntax and the author confirms it.

Message ids and texts ("what is wrong. Fix: how"; `{{path}}` is the dotted path, for example `db.password`):
- `unlistedSecret`: "The secret at `{{path}}` is wrapped in the schema but its path is not in `secrets`, so validator messages may echo it. Fix: add the path to `config(..., { secrets })`." Reported on the object property that holds the secret (from the key to the end of the value). Data `{ path }`.
- `addSecretPath` (suggestion): "The path `{{path}}` is missing from the `secrets` option. Fix: add it to `secrets`." Data `{ path }`.

Rule contract:
- Signature judged: a call of `config` imported from `@better-effect/config` with the schema as first argument, the source as second and the options object as optional third argument (api-spec `config(schema, source, options?)`). The task text writes `config(schema, options?)`; the api-spec (section 2 of the config package) is authoritative, so the options are the THIRD argument and `secrets` is an array of PATHS, each path an array of keys: `{ secrets: [['db', 'password']] }`, not dotted strings. See Findings of T-972.
- Secret discovery walks the schema expression with a path (a list of keys), starting with the empty path:
  1. an object literal: for each plain property (identifier or string-literal key, not computed, not a spread, not a method) walk its value with the key appended;
  2. a call of `secret(...)` or `redacted(...)` imported from `@better-effect/config`: a secret at the current path (the property that holds it is the report node; a secret at the empty path, with no property, is not reported);
  3. any other call: walk each argument with the same path (this reaches `object({...})`, `optional(object({...}))`, `pipe(string(), transform((s) => redacted(s)))`); a function argument is walked through its returned expression (arrow expression body, or the argument of a `return` that is the last statement);
  4. anything else (identifier, member access, array, spread, conditional) is not followed.
- The first argument may also be an identifier bound to a same-file `const` with an initialiser: that initialiser is walked. An identifier that is imported, a `let`/`var`, a parameter or a function result is not followed (cannot see: no report).
- One report per distinct path (a property that holds a secret twice is reported once).
- Listed paths: the third argument, when an object literal with a property `secrets` whose value is an array literal of array literals of string literals. A path is listed when its keys equal one of them exactly (order matters, `['db', 'password']` does not list `['password']`).
- Unknown listing: when the third argument exists but is not an object literal (identifier, call), or is an object literal with a spread element, or its `secrets` is not an array literal, or an element of it is not an array literal of string literals, the rule cannot know the list: it STILL reports (the author must show the list to silence it), but offers NO suggestion.
- Suggestion `addSecretPath` (single quotes, one line, the rest of the file unchanged):
  1. no third argument: append `, { secrets: [['<k1>', '<k2>']] }` right after the last argument;
  2. third argument is `{}` (no property): the object becomes `{ secrets: [['<k1>', '<k2>']] }`;
  3. third argument is an object literal without `secrets` (properties only): `, secrets: [['<k1>', '<k2>']]` is appended after its last property;
  4. `secrets` is an array literal: `, ['<k1>', '<k2>']` is appended after its last element; an empty array becomes `[['<k1>', '<k2>']]`.
- Every report has its own suggestion that adds only its own path; two unlisted secrets give two reports and two independent suggestions.
- `secret`, `redacted` or `config` from any other module, and a schema without secrets, are not judged.
- Syntax only; `@typed` does not apply. Same output in oxlint, ESLint 10 and rslint (suggestions in hosts that support them).

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the output of the suggestion when one is offered). Positions are 1-based line:column of the reported property. Sources carry their own import lines.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-unlisted-secret` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And `config`, `envSource` and `secret` are imported from `@better-effect/config` in every source below
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:suggest @QG-10 @S-config-19 @Q-API-config-02
Scenario: a nested secret with no options gets the options object as a suggestion
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 3:50 covering "password: secret(string())" with data path `db.password`
  And it offers suggestion `addSecretPath` and no autofix
  And applying the suggestion gives the second block
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load = config(object({ db: object({ password: secret(string()) }) }), envSource());
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load = config(object({ db: object({ password: secret(string()) }) }), envSource(), { secrets: [['db', 'password']] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:suggest @QG-10 @S-config-19
Scenario: a top-level secret is a path of one key
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 3:38 covering "token: secret(string())" with data path `token`
  And applying suggestion `addSecretPath` gives the second block
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load2 = config(object({ token: secret(string()) }), envSource());
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load2 = config(object({ token: secret(string()) }), envSource(), { secrets: [['token']] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:suggest @QG-10 @S-config-19
Scenario: an empty options object receives the `secrets` property
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 3:38 covering "token: secret(string())"
  And applying suggestion `addSecretPath` gives the second block
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load3 = config(object({ token: secret(string()) }), envSource(), {});
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load3 = config(object({ token: secret(string()) }), envSource(), { secrets: [['token']] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:suggest @QG-10 @S-config-19
Scenario: a `secrets` list without the path gets the path appended
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 3:75 covering "password: secret(string())"
  And applying suggestion `addSecretPath` gives the second block
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load4 = config(object({ db: object({ user: secret(string()), password: secret(string()) }) }), envSource(), { secrets: [['db', 'user']] });
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load4 = config(object({ db: object({ user: secret(string()), password: secret(string()) }) }), envSource(), { secrets: [['db', 'user'], ['db', 'password']] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:suggest @QG-10 @S-config-19
Scenario: an empty `secrets` array receives the path
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 3:38 covering "key: secret(string())"
  And applying suggestion `addSecretPath` gives the second block
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load5 = config(object({ key: secret(string()) }), envSource(), { secrets: [] });
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load5 = config(object({ key: secret(string()) }), envSource(), { secrets: [['key']] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:suggest @QG-10 @S-config-19
Scenario: an options object with other properties gets `secrets` appended
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 3:38 covering "key: secret(string())"
  And applying suggestion `addSecretPath` gives the second block
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load6 = config(object({ key: secret(string()) }), envSource(), { extra: true });
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load6 = config(object({ key: secret(string()) }), envSource(), { extra: true, secrets: [['key']] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:suggest @QG-10 @S-config-19
Scenario: a secret made with `redacted` inside a transform is found
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 3:38 covering "dsn: pipe("
  And applying suggestion `addSecretPath` gives the second block
```
```ts
import { config, envSource, redacted } from '@better-effect/config';
import { object, pipe, string, transform } from 'valibot';
export const load7 = config(object({ dsn: pipe(string(), transform((s) => redacted(s))) }), envSource());
```
```ts
import { config, envSource, redacted } from '@better-effect/config';
import { object, pipe, string, transform } from 'valibot';
export const load7 = config(object({ dsn: pipe(string(), transform((s) => redacted(s))) }), envSource(), { secrets: [['dsn']] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:suggest @QG-10 @S-config-19
Scenario: a plain object literal schema is walked the same way
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 3:37 covering "password: secret(string())" with data path `db.password`
  And applying suggestion `addSecretPath` gives the second block
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { string } from 'valibot';
export const load8 = config({ db: { password: secret(string()) } }, envSource());
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { string } from 'valibot';
export const load8 = config({ db: { password: secret(string()) } }, envSource(), { secrets: [['db', 'password']] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:suggest @QG-10 @S-config-19
Scenario: a schema held in a same-file const is followed
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 3:25 covering "token: secret(string())"
  And the report is on the property inside the const
  And applying suggestion `addSecretPath` edits the `config(...)` call and gives the second block
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
const schema = object({ token: secret(string()) });
export const load9 = config(schema, envSource());
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
const schema = object({ token: secret(string()) });
export const load9 = config(schema, envSource(), { secrets: [['token']] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:suggest @QG-10 @S-config-19
Scenario: two unlisted secrets give two reports with independent suggestions
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 3:39 covering "user: secret(string())" with data path `user`
  And it reports `unlistedSecret` at 3:63 covering "pass: secret(string())" with data path `pass`
  And each report offers suggestion `addSecretPath` that adds only its own path
  And the second block is the suggestion of the first report and the third block the suggestion of the second
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load10 = config(object({ user: secret(string()), pass: secret(string()) }), envSource());
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load10 = config(object({ user: secret(string()), pass: secret(string()) }), envSource(), { secrets: [['user']] });
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load10 = config(object({ user: secret(string()), pass: secret(string()) }), envSource(), { secrets: [['pass']] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:none @QG-10 @S-config-19
Scenario: valid, the path is listed
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load11 = config(object({ db: object({ password: secret(string()) }) }), envSource(), { secrets: [['db', 'password']] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:suggest @QG-10 @S-config-19
Scenario: a listed path with another key order does not list this path
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 3:52 covering "password: secret(string())"
  And applying suggestion `addSecretPath` gives the second block, which appends the exact path
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load12 = config(object({ db: object({ password: secret(string()) }) }), envSource(), { secrets: [['password']] });
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load12 = config(object({ db: object({ password: secret(string()) }) }), envSource(), { secrets: [['password'], ['db', 'password']] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:none @QG-10 @S-config-19
Scenario: valid, a schema imported from another file cannot be seen
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { config, envSource } from '@better-effect/config';
import { schema } from './schema.ts';
export const load13 = config(schema, envSource());
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:none @QG-10
Scenario: valid, a schema without secrets
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { config, envSource } from '@better-effect/config';
import { number, object, string } from 'valibot';
export const load14 = config(object({ host: string(), port: number() }), envSource());
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:none @QG-10
Scenario: valid, `secret` and `config` from other modules are not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { config } from 'other-config-lib';
import { secret } from 'other-secret-lib';
import { object, string } from 'valibot';
export const load15 = config(object({ token: secret(string()) }), {});
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:none @QG-10 @S-config-19
Scenario: an options spread cannot be read, so it is reported without a suggestion
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 4:39 covering "token: secret(string())"
  And it offers no suggestion
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
declare const base: { secrets?: readonly (readonly string[])[] };
export const load16 = config(object({ token: secret(string()) }), envSource(), { ...base });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:none @QG-10 @S-config-19
Scenario: options held in an identifier are reported without a suggestion
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 4:39 covering "token: secret(string())"
  And it offers no suggestion
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
declare const options: { readonly secrets: readonly (readonly string[])[] };
export const load17 = config(object({ token: secret(string()) }), envSource(), options);
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:none @QG-10 @S-config-19
Scenario: a `secrets` list with a spread element is reported without a suggestion
  Given the source below
  When the rule runs
  Then it reports `unlistedSecret` at 4:39 covering "token: secret(string())"
  And it offers no suggestion
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
declare const shared: readonly (readonly string[])[];
export const load18 = config(object({ token: secret(string()) }), envSource(), { secrets: [...shared] });
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:none @QG-10
Scenario: exceptional, computed keys and spreads inside the schema are not followed
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
declare const key: string;
declare const rest: Record<string, never>;
export const load19 = config(object({ [key]: secret(string()), ...rest }), envSource());
```

```gherkin
@rule:no-unlisted-secret @phase3 @catalogue:28 @fix:suggest @QG-10 @S-config-19
Scenario: same diagnostics in every host
  Given a source that differs from the earlier scenarios
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `unlistedSecret` at 3:39 covering "apiKey: secret(string())" with the same message text
  And positions are identical in all hosts
```
```ts
import { config, envSource, secret } from '@better-effect/config';
import { object, string } from 'valibot';
export const load20 = config(object({ apiKey: secret(string()) }), envSource());
```

```gherkin
Scenario: bracketed keys (T-1286, kit-computed-keys.feature.md)
  Given options { ['secrets']: [['token']] } then the listed secret is not reported
  And options { [key]: [['token']] } cannot be read, so `unlistedSecret` is reported at 4:39 covering "token: secret(string())" without a suggestion
```
Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnlistedSecretRule } from '../../src/rules/no-unlisted-secret.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'no-unlisted-secret';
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
      // An empty list asserts that the report carries no suggestion.
      suggestions: suggestion === undefined ? [] : [suggestion],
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
    name: '[no-unlisted-secret] valid, a bracketed `secrets` key lists the path',
    code: lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      "export const load21 = config(object({ token: secret(string()) }), envSource(), { ['secrets']: [['token']] });",
    ),
  },
  {
    name: '[no-unlisted-secret] valid, the path is listed',
    code: lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      "export const load11 = config(object({ db: object({ password: secret(string()) }) }), envSource(), { secrets: [['db', 'password']] });",
    ),
  },
  {
    name: '[no-unlisted-secret] valid, a schema imported from another file cannot be seen',
    code: lines(
      "import { config, envSource } from '@better-effect/config';",
      "import { schema } from './schema.ts';",
      'export const load13 = config(schema, envSource());',
    ),
  },
  {
    name: '[no-unlisted-secret] valid, a schema without secrets',
    code: lines(
      "import { config, envSource } from '@better-effect/config';",
      "import { number, object, string } from 'valibot';",
      'export const load14 = config(object({ host: string(), port: number() }), envSource());',
    ),
  },
  {
    name: '[no-unlisted-secret] valid, `secret` and `config` from other modules are not judged',
    code: lines(
      "import { config } from 'other-config-lib';",
      "import { secret } from 'other-secret-lib';",
      "import { object, string } from 'valibot';",
      'export const load15 = config(object({ token: secret(string()) }), {});',
    ),
  },
  {
    name: '[no-unlisted-secret] exceptional, computed keys and spreads inside the schema are not followed',
    code: lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'declare const key: string;',
      'declare const rest: Record<string, never>;',
      'export const load19 = config(object({ [key]: secret(string()), ...rest }), envSource());',
    ),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    'options with an unreadable computed key are reported without a suggestion',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'declare const key: string;',
      "export const load22 = config(object({ token: secret(string()) }), envSource(), { [key]: [['token']] });",
    ),
    [at('unlistedSecret', 4, 39, 'token: secret(string())', undefined)],
    null,
    {},
  ),
  invalid1(
    'a nested secret with no options gets the options object as a suggestion',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load = config(object({ db: object({ password: secret(string()) }) }), envSource());',
    ),
    [
      at(
        'unlistedSecret',
        3,
        50,
        'password: secret(string())',
        { path: 'db.password' },
        {
          messageId: 'addSecretPath',
          output: lines(
            "import { config, envSource, secret } from '@better-effect/config';",
            "import { object, string } from 'valibot';",
            "export const load = config(object({ db: object({ password: secret(string()) }) }), envSource(), { secrets: [['db', 'password']] });",
          ),
          data: { path: 'db.password' },
        },
      ),
    ],
    null,
    {},
  ),
  invalid1(
    'a top-level secret is a path of one key',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load2 = config(object({ token: secret(string()) }), envSource());',
    ),
    [
      at(
        'unlistedSecret',
        3,
        38,
        'token: secret(string())',
        { path: 'token' },
        {
          messageId: 'addSecretPath',
          output: lines(
            "import { config, envSource, secret } from '@better-effect/config';",
            "import { object, string } from 'valibot';",
            "export const load2 = config(object({ token: secret(string()) }), envSource(), { secrets: [['token']] });",
          ),
          data: { path: 'token' },
        },
      ),
    ],
    null,
    {},
  ),
  invalid1(
    'an empty options object receives the `secrets` property',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load3 = config(object({ token: secret(string()) }), envSource(), {});',
    ),
    [
      at('unlistedSecret', 3, 38, 'token: secret(string())', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, secret } from '@better-effect/config';",
          "import { object, string } from 'valibot';",
          "export const load3 = config(object({ token: secret(string()) }), envSource(), { secrets: [['token']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'a `secrets` list without the path gets the path appended',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      "export const load4 = config(object({ db: object({ user: secret(string()), password: secret(string()) }) }), envSource(), { secrets: [['db', 'user']] });",
    ),
    [
      at('unlistedSecret', 3, 75, 'password: secret(string())', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, secret } from '@better-effect/config';",
          "import { object, string } from 'valibot';",
          "export const load4 = config(object({ db: object({ user: secret(string()), password: secret(string()) }) }), envSource(), { secrets: [['db', 'user'], ['db', 'password']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'an empty `secrets` array receives the path',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load5 = config(object({ key: secret(string()) }), envSource(), { secrets: [] });',
    ),
    [
      at('unlistedSecret', 3, 38, 'key: secret(string())', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, secret } from '@better-effect/config';",
          "import { object, string } from 'valibot';",
          "export const load5 = config(object({ key: secret(string()) }), envSource(), { secrets: [['key']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'an options object with other properties gets `secrets` appended',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load6 = config(object({ key: secret(string()) }), envSource(), { extra: true });',
    ),
    [
      at('unlistedSecret', 3, 38, 'key: secret(string())', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, secret } from '@better-effect/config';",
          "import { object, string } from 'valibot';",
          "export const load6 = config(object({ key: secret(string()) }), envSource(), { extra: true, secrets: [['key']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'a secret made with `redacted` inside a transform is found',
    lines(
      "import { config, envSource, redacted } from '@better-effect/config';",
      "import { object, pipe, string, transform } from 'valibot';",
      'export const load7 = config(object({ dsn: pipe(string(), transform((s) => redacted(s))) }), envSource());',
    ),
    [
      at('unlistedSecret', 3, 38, 'dsn: pipe(', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, redacted } from '@better-effect/config';",
          "import { object, pipe, string, transform } from 'valibot';",
          "export const load7 = config(object({ dsn: pipe(string(), transform((s) => redacted(s))) }), envSource(), { secrets: [['dsn']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'a plain object literal schema is walked the same way',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { string } from 'valibot';",
      'export const load8 = config({ db: { password: secret(string()) } }, envSource());',
    ),
    [
      at(
        'unlistedSecret',
        3,
        37,
        'password: secret(string())',
        { path: 'db.password' },
        {
          messageId: 'addSecretPath',
          output: lines(
            "import { config, envSource, secret } from '@better-effect/config';",
            "import { string } from 'valibot';",
            "export const load8 = config({ db: { password: secret(string()) } }, envSource(), { secrets: [['db', 'password']] });",
          ),
          data: { path: 'db.password' },
        },
      ),
    ],
    null,
    {},
  ),
  invalid1(
    'a schema held in a same-file const is followed',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'const schema = object({ token: secret(string()) });',
      'export const load9 = config(schema, envSource());',
    ),
    [
      at('unlistedSecret', 3, 25, 'token: secret(string())', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, secret } from '@better-effect/config';",
          "import { object, string } from 'valibot';",
          'const schema = object({ token: secret(string()) });',
          "export const load9 = config(schema, envSource(), { secrets: [['token']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'two unlisted secrets give two reports with independent suggestions',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load10 = config(object({ user: secret(string()), pass: secret(string()) }), envSource());',
    ),
    [
      at(
        'unlistedSecret',
        3,
        39,
        'user: secret(string())',
        { path: 'user' },
        {
          messageId: 'addSecretPath',
          output: lines(
            "import { config, envSource, secret } from '@better-effect/config';",
            "import { object, string } from 'valibot';",
            "export const load10 = config(object({ user: secret(string()), pass: secret(string()) }), envSource(), { secrets: [['user']] });",
          ),
          data: { path: 'user' },
        },
      ),
      at(
        'unlistedSecret',
        3,
        63,
        'pass: secret(string())',
        { path: 'pass' },
        {
          messageId: 'addSecretPath',
          output: lines(
            "import { config, envSource, secret } from '@better-effect/config';",
            "import { object, string } from 'valibot';",
            "export const load10 = config(object({ user: secret(string()), pass: secret(string()) }), envSource(), { secrets: [['pass']] });",
          ),
          data: { path: 'pass' },
        },
      ),
    ],
    null,
    {},
  ),
  invalid1(
    'a listed path with another key order does not list this path',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      "export const load12 = config(object({ db: object({ password: secret(string()) }) }), envSource(), { secrets: [['password']] });",
    ),
    [
      at('unlistedSecret', 3, 52, 'password: secret(string())', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, secret } from '@better-effect/config';",
          "import { object, string } from 'valibot';",
          "export const load12 = config(object({ db: object({ password: secret(string()) }) }), envSource(), { secrets: [['password'], ['db', 'password']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'an options spread cannot be read, so it is reported without a suggestion',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'declare const base: { secrets?: readonly (readonly string[])[] };',
      'export const load16 = config(object({ token: secret(string()) }), envSource(), { ...base });',
    ),
    [at('unlistedSecret', 4, 39, 'token: secret(string())', undefined)],
    null,
    {},
  ),
  invalid1(
    'options held in an identifier are reported without a suggestion',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'declare const options: { readonly secrets: readonly (readonly string[])[] };',
      'export const load17 = config(object({ token: secret(string()) }), envSource(), options);',
    ),
    [at('unlistedSecret', 4, 39, 'token: secret(string())', undefined)],
    null,
    {},
  ),
  invalid1(
    'a `secrets` list with a spread element is reported without a suggestion',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'declare const shared: readonly (readonly string[])[];',
      'export const load18 = config(object({ token: secret(string()) }), envSource(), { secrets: [...shared] });',
    ),
    [at('unlistedSecret', 4, 39, 'token: secret(string())', undefined)],
    null,
    {},
  ),
  invalid1(
    'same diagnostics in every host',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load20 = config(object({ apiKey: secret(string()) }), envSource());',
    ),
    [
      at(
        'unlistedSecret',
        3,
        39,
        'apiKey: secret(string())',
        { path: 'apiKey' },
        {
          messageId: 'addSecretPath',
          output: lines(
            "import { config, envSource, secret } from '@better-effect/config';",
            "import { object, string } from 'valibot';",
            "export const load20 = config(object({ apiKey: secret(string()) }), envSource(), { secrets: [['apiKey']] });",
          ),
          data: { path: 'apiKey' },
        },
      ),
    ],
    null,
    {},
  ),
];

runRuleCases(NAME, noUnlistedSecretRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-unlisted-secret options', () => {
  it('[no-unlisted-secret] the rule has no options: none is accepted, any object is rejected', () => {
    expect(acceptsOptions(NAME, noUnlistedSecretRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noUnlistedSecretRule, [{ unknown: true }])).toBe(false);
  });
});
