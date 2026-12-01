/*
# Feature: yagni-effect/no-leaked-secret (packages/lint, src/rules/no-leaked-secret.ts)

Task T-970 (lint backlog batch E, REPLAN-lint-backlog-2026-11-30). Catalogue row: #27 `no-leaked-secret` (QG-10 S-config; S-config-16, S-config-17, S-config-20, D-50), severity error, needs syntax-subset, fix none, engine L1, letter R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/no-leaked-secret`. Unit tests are generated from this BDD description.

A secret wrapped by `redacted` or `secret` prints as a placeholder everywhere by itself; `reveal(x)` is the one door to the raw value. The rule keeps that door away from text and telemetry: a revealed value that is built straight into a log call, a template string, `JSON.stringify`, a span attribute or a failure is reported. With the option `allowRevealIn` the door is also restricted to named boundary modules. The rule has no autofix and no suggestion: the author decides where the boundary is.

Message ids and texts (catalogue wording, "what is wrong. Fix: how"):
- `leakedSecret`: "`reveal(x)` is used in a log, template string, `JSON.stringify`, span attribute or failure, which would print the secret. Fix: call `reveal` only at the last step, at the boundary that needs the raw value." Reported on the `reveal(...)` call expression (start of the callee).
- `revealOutsideBoundary` (added by this feature, not in the task text): "`reveal(...)` is called in a file that is not listed in `allowRevealIn`. Fix: move the call into one of the boundary modules." Reported on the `reveal(...)` call expression. Only when the option `allowRevealIn` is a non-empty array.

Rule contract:
- Recognised `reveal`: a named import `reveal` (also renamed, `import { reveal as unwrap }`) from the module `@better-effect/config` (or a sub-path of it). A `reveal` from another module, a local function, or an undeclared name is not judged. Dormant until `@better-effect/config` ships (matched by import name, precedent T-805).
- Sink contexts. For a recognised call C the rule walks up from C through its ancestors and stops at the first function boundary (function declaration, function expression, arrow function, method) or at the enclosing statement, whichever comes first. C is a leak when an ancestor on that path is one of:
  1. an untyped template literal (`` `...${C}...` ``); a TAGGED template (`sql`...${C}``) is not a sink, the tag decides what happens to the value;
  2. an argument of `JSON.stringify(...)`;
  3. an argument of a `console.<method>(...)` call (any method);
  4. an argument of a logger call: a call whose callee is a member expression with a property in the logger method list (`DEFAULT_LOGGER_METHODS = ['log', 'info', 'warn', 'error', 'debug']` plus the option `sinks`) and whose object is the identifier `log` or `logger`, or a member expression ending in `.log` or `.logger` (`deps.log`, `ctx.deps.logger`);
  5. the value of the property `attributes` in an object-literal argument of a `traced(...)` call imported from `@better-effect/otel`;
  6. an argument of `new X(...)` where `X` is a class declared in the same file that extends `NamedError(...)` imported from `@better-effect/core` (a failure would carry the value on the wire);
  7. an argument of a call of `fail(...)` or `<identifier>.fail(...)` (the op context failure channel).
- One report per `reveal` call: a call that sits in two sink contexts (`log.info(`k=${reveal(k)}`)`) is reported once.
- Not followed (known limits of a syntax rule, covered as exceptional scenarios): a revealed value first bound to a variable (`const raw = reveal(k); log.info(raw)`), a value passed through a helper, and a `reveal` inside a nested function of a sink argument (`log.info(() => reveal(k))`, the function boundary ends the walk).
- Option `allowRevealIn` (array of path globs, default exported constant `DEFAULT_ALLOW_REVEAL_IN = []`): when non-empty, a recognised `reveal` call in a file whose path (relative to the project root, forward slashes) matches no glob is reported as `revealOutsideBoundary`; in a matching file the location is fine, but the sink check still applies. A call that is both outside the boundary and in a sink is reported once, as `leakedSecret`. Glob syntax: `**` any number of path segments, `*` any characters inside one segment, `?` one character.
- Option `sinks` (array of strings, default exported constant `DEFAULT_SINKS = []`): extra logger method names, added to `DEFAULT_LOGGER_METHODS`. Both options are validated by the rule schema: a non-array or a non-string element is a configuration error.
- Syntax only; `@typed` does not apply. Same output in oxlint, ESLint 10 and rslint. No fix, so no idempotency scenario.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source). Positions are 1-based line:column of the reported `reveal(...)` call. Sources carry their own import lines.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-leaked-secret` is enabled at severity error
  And the file under lint is `src/sample.ts` unless a scenario names another
  And the host is any of oxlint, ESLint 10 or rslint
  And options are empty unless a scenario says otherwise
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16 @D-50
Scenario: a revealed value inside a template literal is reported
  Given the source below
  When the rule runs
  Then it reports `leakedSecret` at 3:67 covering "reveal(token)"
  And it offers no fix and no suggestion
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
export const line = (token: Redacted<string>): string => `token=${reveal(token)}`;
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16
Scenario: a revealed value passed to a logger method is reported
  Given the source below
  When the rule runs
  Then it reports `leakedSecret` at 5:20 covering "reveal(key)"
  And it reports `leakedSecret` at 6:12 covering "reveal(key)"
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
declare const log: { info(...args: unknown[]): void; warn(...args: unknown[]): void };
export function audit(key: Redacted<string>): void {
  log.info('auth', reveal(key));
  log.warn(reveal(key));
}
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16
Scenario: a logger reached through `deps.log` is a sink too
  Given the source below
  When the rule runs
  Then it reports `leakedSecret` at 5:25 covering "reveal(key)"
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
interface Deps { readonly log: { debug(...args: unknown[]): void } }
export function audit(deps: Deps, key: Redacted<string>): void {
  deps.log.debug({ key: reveal(key) });
}
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16
Scenario: a revealed value inside `JSON.stringify` is reported
  Given the source below
  When the rule runs
  Then it reports `leakedSecret` at 3:76 covering "reveal(key)"
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
export const body = (key: Redacted<string>): string => JSON.stringify({ k: reveal(key) });
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16
Scenario: a revealed value passed to a console method is reported
  Given the source below
  When the rule runs
  Then it reports `leakedSecret` at 4:37 covering "reveal(password)"
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
export function debugDump(password: Redacted<string>): void {
  console.error('login failed for', reveal(password));
}
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16
Scenario: a call that sits in two sinks is reported once
  Given the source below
  When the rule runs
  Then it reports `leakedSecret` at 4:78 covering "reveal(key)"
  And no second report is made for the same call
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
declare const logger: { error(message: string): void };
export const fail = (key: Redacted<string>): void => logger.error(`bad key ${reveal(key)}`);
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16
Scenario: a renamed import of `reveal` is recognised
  Given the source below
  When the rule runs
  Then it reports `leakedSecret` at 3:67 covering "unwrap(token)"
```
```ts
import { reveal as unwrap } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
export const line = (token: Redacted<string>): string => `token=${unwrap(token)}`;
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16 @DL-50
Scenario: a revealed value in the `attributes` of `traced` is reported
  Given the source below
  When the rule runs
  Then it reports `leakedSecret` at 6:89 covering "reveal(key)"
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
import { traced } from '@better-effect/otel';
import type { Op } from '@better-effect/core';
declare const load: Op<string>;
export const run = (key: Redacted<string>) => traced('load', load, { attributes: { key: reveal(key) } });
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-20 @D-24
Scenario: a revealed value in the constructor of a tagged failure is reported
  Given the source below
  When the rule runs
  Then it reports `leakedSecret` at 5:84 covering "reveal(key)"
```
```ts
import { NamedError } from '@better-effect/core';
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
class AuthFailed extends NamedError('AuthFailed')<{ key: string }> {}
export const denied = (key: Redacted<string>): AuthFailed => new AuthFailed({ key: reveal(key) });
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-20
Scenario: a revealed value given to `fail(...)` is reported
  Given the source below
  When the rule runs
  Then it reports `leakedSecret` at 6:24 covering "reveal(key)"
```
```ts
import { op } from '@better-effect/core';
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
export const check = (key: Redacted<string>) =>
  op<{ errors: { key: string } }>()(async ({ fail }) => {
    return fail({ key: reveal(key) });
  });
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16
Scenario: the option `sinks` adds a logger method name
  Given the option `sinks: ['audit']`
  And the source below
  When the rule runs
  Then it reports `leakedSecret` at 4:73 covering "reveal(key)"
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
declare const log: { audit(...args: unknown[]): void };
export const record = (key: Redacted<string>): void => log.audit('key', reveal(key));
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16
Scenario: without the option a method outside the default list is not a sink
  Given no options
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
declare const log: { audit(...args: unknown[]): void };
export const record2 = (key: Redacted<string>): void => log.audit('key', reveal(key));
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-17
Scenario: valid, the revealed value goes into a call that needs the raw value
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
declare function connect(options: { password: string }): void;
export const open = (pw: Redacted<string>): void => connect({ password: reveal(pw) });
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10
Scenario: valid, a `reveal` of another library is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { reveal } from 'some-reveal-lib';
export const line = (token: string): string => `token=${reveal(token)}`;
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10
Scenario: valid, a local function named `reveal` is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
const reveal = (value: string): string => value.trim();
export const line = (token: string): string => `token=${reveal(token)}`;
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-17
Scenario: valid, a tagged template decides what happens to the value
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
declare function sql(parts: TemplateStringsArray, ...values: unknown[]): string;
export const query = (pw: Redacted<string>): string => sql`select ${reveal(pw)}`;
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16
Scenario: valid, a class that is not a tagged failure takes the raw value
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
class Credentials {
  constructor(readonly key: string) {}
}
export const make = (key: Redacted<string>): Credentials => new Credentials(reveal(key));
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16
Scenario: valid, logging the wrapped secret itself prints the placeholder
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { Redacted } from '@better-effect/config';
export const show = (token: Redacted<string>): void => console.log('token', token);
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10
Scenario: exceptional, a value bound to a variable first is not followed
  Given the source below
  When the rule runs
  Then it reports nothing
  And this is a known limit of a syntax rule
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
export function show(token: Redacted<string>): void {
  const raw = reveal(token);
  console.log(raw);
}
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10
Scenario: exceptional, a `reveal` inside a function that is a sink argument is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
  And the function boundary ends the upward walk
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
declare const log: { info(...args: unknown[]): void };
export const lazy = (token: Redacted<string>): void => log.info(() => reveal(token));
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-20
Scenario: allowRevealIn, a `reveal` outside the boundary globs is reported
  Given the option `allowRevealIn: ['src/boundary/**']`
  And the file under lint is `src/app.ts`
  And the source below
  When the rule runs
  Then it reports `revealOutsideBoundary` at 4:73 covering "reveal(pw)"
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
declare function connect(options: { password: string }): void;
export const open = (pw: Redacted<string>): void => connect({ password: reveal(pw) });
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-20
Scenario: allowRevealIn, a `reveal` inside a boundary file is fine
  Given the option `allowRevealIn: ['src/boundary/**']`
  And the file under lint is `src/boundary/db.ts`
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
declare function connect(options: { password: string }): void;
export const openDb = (pw: Redacted<string>): void => connect({ password: reveal(pw) });
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16
Scenario: allowRevealIn, a sink inside a boundary file is still a leak and is reported once
  Given the option `allowRevealIn: ['src/boundary/**']`
  And the file under lint is `src/boundary/db.ts`
  And the source below
  When the rule runs
  Then it reports `leakedSecret` at 3:73 covering "reveal(pw)"
  And it does not also report `revealOutsideBoundary`
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
export const describeDb = (pw: Redacted<string>): string => `password ${reveal(pw)}`;
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-20
Scenario: allowRevealIn with several globs, a `*` glob stays inside one segment
  Given the option `allowRevealIn: ['src/boundary/*.ts', 'src/edge/**']`
  And the file under lint is `src/boundary/deep/db.ts`
  And the source below
  When the rule runs
  Then it reports `revealOutsideBoundary` at 4:77 covering "reveal(pw)"
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
declare function connect(options: { password: string }): void;
export const openDeep = (pw: Redacted<string>): void => connect({ password: reveal(pw) });
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10
Scenario: an empty `allowRevealIn` restricts nothing
  Given the option `allowRevealIn: []`
  And the file under lint is `src/app.ts`
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
declare function connect(options: { password: string }): void;
export const openEmpty = (pw: Redacted<string>): void => connect({ password: reveal(pw) });
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10
Scenario: invalid options are configuration errors
  Given the option objects `{ allowRevealIn: 'src/**' }`, `{ sinks: [1] }` and `{ unknown: true }`
  When the options are checked against the rule schema
  Then each of them is rejected
  And `{}`, `{ allowRevealIn: ['src/boundary/**'] }` and `{ sinks: ['audit'] }` are accepted
```
```ts
export const optionExamples = [{}, { allowRevealIn: ['src/boundary/**'] }, { sinks: ['audit'] }];
```

```gherkin
@rule:no-leaked-secret @phase3 @catalogue:27 @fix:none @QG-10 @S-config-16
Scenario: same diagnostics in every host
  Given a source that differs from the earlier scenarios
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `leakedSecret` at 3:71 covering "reveal(apiKey)" with the same message text
  And positions are identical in all hosts
```
```ts
import { reveal } from '@better-effect/config';
import type { Redacted } from '@better-effect/config';
export const header = (apiKey: Redacted<string>): string => `Bearer ${reveal(apiKey)}`;
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noLeakedSecretRule } from '../../src/rules/no-leaked-secret.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'no-leaked-secret';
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
    name: '[no-leaked-secret] without the option a method outside the default list is not a sink',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare const log: { audit(...args: unknown[]): void };',
      "export const record2 = (key: Redacted<string>): void => log.audit('key', reveal(key));",
    ),
  },
  {
    name: '[no-leaked-secret] valid, the revealed value goes into a call that needs the raw value',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare function connect(options: { password: string }): void;',
      'export const open = (pw: Redacted<string>): void => connect({ password: reveal(pw) });',
    ),
  },
  {
    name: '[no-leaked-secret] valid, a `reveal` of another library is not judged',
    code: lines(
      "import { reveal } from 'some-reveal-lib';",
      'export const line = (token: string): string => `token=${reveal(token)}`;',
    ),
  },
  {
    name: '[no-leaked-secret] valid, a local function named `reveal` is not judged',
    code: lines(
      'const reveal = (value: string): string => value.trim();',
      'export const line = (token: string): string => `token=${reveal(token)}`;',
    ),
  },
  {
    name: '[no-leaked-secret] valid, a tagged template decides what happens to the value',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare function sql(parts: TemplateStringsArray, ...values: unknown[]): string;',
      'export const query = (pw: Redacted<string>): string => sql`select ${reveal(pw)}`;',
    ),
  },
  {
    name: '[no-leaked-secret] valid, a class that is not a tagged failure takes the raw value',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'class Credentials {',
      '  constructor(readonly key: string) {}',
      '}',
      'export const make = (key: Redacted<string>): Credentials => new Credentials(reveal(key));',
    ),
  },
  {
    name: '[no-leaked-secret] valid, logging the wrapped secret itself prints the placeholder',
    code: lines(
      "import type { Redacted } from '@better-effect/config';",
      "export const show = (token: Redacted<string>): void => console.log('token', token);",
    ),
  },
  {
    name: '[no-leaked-secret] exceptional, a value bound to a variable first is not followed',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export function show(token: Redacted<string>): void {',
      '  const raw = reveal(token);',
      '  console.log(raw);',
      '}',
    ),
  },
  {
    name: '[no-leaked-secret] exceptional, a `reveal` inside a function that is a sink argument is not judged',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare const log: { info(...args: unknown[]): void };',
      'export const lazy = (token: Redacted<string>): void => log.info(() => reveal(token));',
    ),
  },
  {
    name: '[no-leaked-secret] allowRevealIn, a `reveal` inside a boundary file is fine',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare function connect(options: { password: string }): void;',
      'export const openDb = (pw: Redacted<string>): void => connect({ password: reveal(pw) });',
    ),
    options: [{ allowRevealIn: ['src/boundary/**'] }],
    filename: 'src/boundary/db.ts',
  },
  {
    name: '[no-leaked-secret] an empty `allowRevealIn` restricts nothing',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare function connect(options: { password: string }): void;',
      'export const openEmpty = (pw: Redacted<string>): void => connect({ password: reveal(pw) });',
    ),
    options: [{ allowRevealIn: [] }],
    filename: 'src/app.ts',
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    'a revealed value inside a template literal is reported',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export const line = (token: Redacted<string>): string => `token=${reveal(token)}`;',
    ),
    [at('leakedSecret', 3, 67, 'reveal(token)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a revealed value passed to a logger method is reported',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare const log: { info(...args: unknown[]): void; warn(...args: unknown[]): void };',
      'export function audit(key: Redacted<string>): void {',
      "  log.info('auth', reveal(key));",
      '  log.warn(reveal(key));',
      '}',
    ),
    [
      at('leakedSecret', 5, 20, 'reveal(key)', undefined),
      at('leakedSecret', 6, 12, 'reveal(key)', undefined),
    ],
    null,
    {},
  ),
  invalid1(
    'a logger reached through `deps.log` is a sink too',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'interface Deps { readonly log: { debug(...args: unknown[]): void } }',
      'export function audit(deps: Deps, key: Redacted<string>): void {',
      '  deps.log.debug({ key: reveal(key) });',
      '}',
    ),
    [at('leakedSecret', 5, 25, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a revealed value inside `JSON.stringify` is reported',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export const body = (key: Redacted<string>): string => JSON.stringify({ k: reveal(key) });',
    ),
    [at('leakedSecret', 3, 76, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a revealed value passed to a console method is reported',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export function debugDump(password: Redacted<string>): void {',
      "  console.error('login failed for', reveal(password));",
      '}',
    ),
    [at('leakedSecret', 4, 37, 'reveal(password)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a call that sits in two sinks is reported once',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare const logger: { error(message: string): void };',
      'export const fail = (key: Redacted<string>): void => logger.error(`bad key ${reveal(key)}`);',
    ),
    [at('leakedSecret', 4, 78, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a renamed import of `reveal` is recognised',
    lines(
      "import { reveal as unwrap } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export const line = (token: Redacted<string>): string => `token=${unwrap(token)}`;',
    ),
    [at('leakedSecret', 3, 67, 'unwrap(token)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a revealed value in the `attributes` of `traced` is reported',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      "import { traced } from '@better-effect/otel';",
      "import type { Op } from '@better-effect/core';",
      'declare const load: Op<string>;',
      "export const run = (key: Redacted<string>) => traced('load', load, { attributes: { key: reveal(key) } });",
    ),
    [at('leakedSecret', 6, 89, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a revealed value in the constructor of a tagged failure is reported',
    lines(
      "import { NamedError } from '@better-effect/core';",
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      "class AuthFailed extends NamedError('AuthFailed')<{ key: string }> {}",
      'export const denied = (key: Redacted<string>): AuthFailed => new AuthFailed({ key: reveal(key) });',
    ),
    [at('leakedSecret', 5, 84, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a revealed value given to `fail(...)` is reported',
    lines(
      "import { op } from '@better-effect/core';",
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export const check = (key: Redacted<string>) =>',
      '  op<{ errors: { key: string } }>()(async ({ fail }) => {',
      '    return fail({ key: reveal(key) });',
      '  });',
    ),
    [at('leakedSecret', 6, 24, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    'the option `sinks` adds a logger method name',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare const log: { audit(...args: unknown[]): void };',
      "export const record = (key: Redacted<string>): void => log.audit('key', reveal(key));",
    ),
    [at('leakedSecret', 4, 73, 'reveal(key)', undefined)],
    null,
    { options: [{ sinks: ['audit'] }] },
  ),
  invalid1(
    'allowRevealIn, a `reveal` outside the boundary globs is reported',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare function connect(options: { password: string }): void;',
      'export const open = (pw: Redacted<string>): void => connect({ password: reveal(pw) });',
    ),
    [at('revealOutsideBoundary', 4, 73, 'reveal(pw)', undefined)],
    null,
    {
      options: [{ allowRevealIn: ['src/boundary/**'] }],
      filename: 'src/app.ts',
    },
  ),
  invalid1(
    'allowRevealIn, a sink inside a boundary file is still a leak and is reported once',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export const describeDb = (pw: Redacted<string>): string => `password ${reveal(pw)}`;',
    ),
    [at('leakedSecret', 3, 73, 'reveal(pw)', undefined)],
    null,
    {
      options: [{ allowRevealIn: ['src/boundary/**'] }],
      filename: 'src/boundary/db.ts',
    },
  ),
  invalid1(
    'allowRevealIn with several globs, a `*` glob stays inside one segment',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare function connect(options: { password: string }): void;',
      'export const openDeep = (pw: Redacted<string>): void => connect({ password: reveal(pw) });',
    ),
    [at('revealOutsideBoundary', 4, 77, 'reveal(pw)', undefined)],
    null,
    {
      options: [{ allowRevealIn: ['src/boundary/*.ts', 'src/edge/**'] }],
      filename: 'src/boundary/deep/db.ts',
    },
  ),
  invalid1(
    'same diagnostics in every host',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export const header = (apiKey: Redacted<string>): string => `Bearer ${reveal(apiKey)}`;',
    ),
    [at('leakedSecret', 3, 71, 'reveal(apiKey)', undefined)],
    null,
    {},
  ),
];

runRuleCases(NAME, noLeakedSecretRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-leaked-secret options', () => {
  it('[no-leaked-secret] invalid options are configuration errors', () => {
    for (const accepted of [{}, { allowRevealIn: ['src/boundary/**'] }, { sinks: ['audit'] }]) {
      expect(acceptsOptions(NAME, noLeakedSecretRule, [accepted])).toBe(true);
    }
    for (const rejected of [
      { allowRevealIn: 'src/**' },
      { sinks: [1] },
      { unknown: true },
    ] as unknown[]) {
      expect(acceptsOptions(NAME, noLeakedSecretRule, [rejected])).toBe(false);
    }
  });
});
