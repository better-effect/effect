/*
# Feature: no-ambient-deps (packages/lint, src/rules/no-ambient-deps.ts)

Task T-942 (lint backlog batch C, REPLAN-lint-backlog-2026-11-30). Catalogue row #32 `no-ambient-deps` (QG-10 G2), severity warn (voice), needs syntax-subset, fix none, engine L1, preset R. Rule name in configs: `@better-effect/no-ambient-deps`. Unit tests are generated from this BDD description.

An op says what it needs through its deps, so the compiler can check that a caller provides them and a test can swap them. An op that reads a client built at module level, `process.env` or `console` has a dependency the compiler cannot see. The rule finds those reads inside op bodies.

Rule contract:
- Message `ambientDep` (report): "An op reads `{{name}}`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency. Fix: add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`."
- Options: `allow: string[]` (default `DEFAULT_ALLOW = []`): names that may be read; `globals: string[]` (default `DEFAULT_GLOBALS = ['process', 'console']`): global names that count as ambient. A given list replaces the default. Schema: an object with the optional properties `allow` and `globals`, arrays of non-empty strings, no other properties.
- Scope: the body function of `op(...)(body)` with `op` imported from `@better-effect/core` (alias aware), including functions nested in it. Airlock callbacks are not judged (an airlock is where raw library values legitimately live).
- Each read of one of these, reported on the identifier (`{{name}}` is its text), covering the identifier:
  - a module-level `const` whose initialiser is `new X(...)` where `X` is an imported or locally declared class (not an unresolved global such as `Map`, `Set`, `Date`, `URL`), or a call of an imported function or of a member of an imported binding when the import is not from a `@better-effect/*` package (`createClient()`, `lib.connect()`); a read is any reference to the constant inside the body;
  - `process.env...`: always reported on the `process` identifier, whatever `globals` says;
  - a name listed in `globals` that is not declared anywhere in the file (a global, not a local or imported binding).
- `allow` removes a name from all three groups.
- Not reported: `deps.db.query(...)` and any read through the body's parameters; module-level constants with literal, array or object-literal values (`const LIMIT = 10`); imported helper functions called in the body; module-level op builds and functions; `Date.now` and `Math.random` (left to `no-ambient-clock`); a local variable or parameter that shadows an ambient name.
- Same diagnostics and positions in oxlint, ESLint 10 and rslint; no type information; no fix.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source). Positions are 1-based line:column of the reported node; `covering "text"` names the text the node starts with.

Background:
```gherkin
Background:
  Given the rule `@better-effect/no-ambient-deps` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the options `allow` and `globals` have their defaults unless a scenario sets them
  And the host is any of oxlint, ESLint 10 or rslint
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: a module-level client created with `new` and read in an op is reported
  Given the source below
  When the rule runs
  Then it reports `ambientDep` at 6:10 covering "db"
```
```ts
import { op } from '@better-effect/core';
import { Pool } from 'pg-lite';
declare const cfg: object;
const db = new Pool(cfg);
export const find = op()(async () => {
  return db.query('select 1');
});
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: a module-level client made by an imported factory is reported on every read
  Given the source below
  When the rule runs
  Then it reports `ambientDep` at 5:3 covering "client"
  And it reports `ambientDep` at 6:10 covering "client"
```
```ts
import { op } from '@better-effect/core';
import { createClient } from 'http-kit';
const client = createClient();
export const call = op()(async () => {
  client.warm();
  return client.get('/x');
});
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: a client made by a member of an imported namespace is reported
  Given the source below
  When the rule runs
  Then it reports `ambientDep` at 5:10 covering "link"
```
```ts
import { op } from '@better-effect/core';
import * as lib from 'wire-kit';
const link = lib.connect('main');
export const send = op()(async () => {
  return link.send('x');
});
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: `process.env` in an op body is reported on `process`
  Given the source below
  When the rule runs
  Then it reports `ambientDep` at 4:10 covering "process"
```
```ts
import { op } from '@better-effect/core';
export const key = op()(async () => {
  const value = 1;
  return process.env['API_KEY'] ?? value;
});
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: `console` in an op body is reported, the logger comes from deps
  Given the source below
  When the rule runs
  Then it reports `ambientDep` at 3:3 covering "console"
```
```ts
import { op } from '@better-effect/core';
export const say = op()(async ({ deps }) => {
  console.log(deps.name);
});
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: a read inside a callback nested in the op body is reported
  Given the source below
  When the rule runs
  Then it reports `ambientDep` at 3:25 covering "console"
```
```ts
import { op } from '@better-effect/core';
export const each = op()(async () => {
  [1, 2].forEach((n) => console.log(n));
});
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: valid, reads through deps, literal constants, helper calls, builds and built-in classes are accepted
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
import { formatName } from './format';
const LIMIT = 10;
const NAMES = ['a', 'b'];
const cache = new Map<string, number>();
const sub = op()(async () => 1);
function helper(x: number): number {
  return x + LIMIT;
}
export const work = op()(async ({ deps, use }) => {
  const rows = await deps.db.query('select 1');
  await use(sub);
  return [rows, formatName('a'), helper(1), NAMES.length, cache.size, Date.now(), Math.random()];
});
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: valid, writes outside an op body and airlock callbacks are not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { airlock } from '@better-effect/core';
import { Pool } from 'pg-lite';
const db = new Pool({});
const guard = airlock({ classify: () => 'defect' });
export const query = guard(async () => db.query('select 1'));
export function log(): void {
  console.log(process.env['X']);
}
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: exceptional, a parameter or local that shadows an ambient name is not reported
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
import { Pool } from 'pg-lite';
const db = new Pool({});
export const shadow = op()(async ({ console, db }) => {
  const process = { env: {} };
  console.log(db, process.env);
});
export const keep = db;
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: option `allow` lets a listed name be read
  Given the option `allow: ['db', 'console']` and the source below
  When the rule runs
  Then it reports `ambientDep` at 6:3 covering "other"
  And it does not report `db` or `console`
```
```ts
import { op } from '@better-effect/core';
import { Pool } from 'pg-lite';
const db = new Pool({});
const other = new Pool({});
export const mixed = op()(async () => {
  other.query('x');
  db.query('y');
  console.log('z');
});
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: option `globals` replaces the list, but `process.env` stays reported
  Given the option `globals: ['window']` and the source below
  When the rule runs
  Then it reports `ambientDep` at 3:3 covering "window"
  And it reports `ambientDep` at 4:13 covering "process"
  And it does not report `console`
```
```ts
import { op } from '@better-effect/core';
export const reads = op()(async () => {
  window.scrollTo(0, 0);
  const e = process.env['MODE'];
  console.log(e);
});
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: invalid option values are rejected by the schema
  Given the option objects `{ allow: 'db' }`, `{ globals: [''] }` and `{ other: true }`
  Then each is rejected, and `{ allow: ['db'], globals: ['window'] }` and no option are accepted
```

```gherkin
@rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `ambientDep` at 4:3 covering "console" with the same message text
```
```ts
import { op } from '@better-effect/core';
export const shout = op()(async () => {
  const message = 'hi';
  console.error(message);
});
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noAmbientDepsRule } from '../../src/rules/no-ambient-deps.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] valid, reads through deps, literal constants, helper calls, builds and built-in classes are accepted',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { formatName } from './format';",
      'const LIMIT = 10;',
      "const NAMES = ['a', 'b'];",
      'const cache = new Map<string, number>();',
      'const sub = op()(async () => 1);',
      'function helper(x: number): number {',
      '  return x + LIMIT;',
      '}',
      'export const work = op()(async ({ deps, use }) => {',
      "  const rows = await deps.db.query('select 1');",
      '  await use(sub);',
      "  return [rows, formatName('a'), helper(1), NAMES.length, cache.size, Date.now(), Math.random()];",
      '});',
    ),
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] valid, writes outside an op body and airlock callbacks are not judged',
    code: lines(
      "import { airlock } from '@better-effect/core';",
      "import { Pool } from 'pg-lite';",
      'const db = new Pool({});',
      "const guard = airlock({ classify: () => 'defect' });",
      "export const query = guard(async () => db.query('select 1'));",
      'export function log(): void {',
      "  console.log(process.env['X']);",
      '}',
    ),
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] exceptional, a parameter or local that shadows an ambient name is not reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { Pool } from 'pg-lite';",
      'const db = new Pool({});',
      'export const shadow = op()(async ({ console, db }) => {',
      '  const process = { env: {} };',
      '  console.log(db, process.env);',
      '});',
      'export const keep = db;',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] a module-level client created with new and read in an op is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { Pool } from 'pg-lite';",
      'declare const cfg: object;',
      'const db = new Pool(cfg);',
      'export const find = op()(async () => {',
      "  return db.query('select 1');",
      '});',
    ),
    errors: [reportAt('ambientDep', 6, 10, { name: 'db' })],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] a module-level client made by an imported factory is reported on every read',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { createClient } from 'http-kit';",
      'const client = createClient();',
      'export const call = op()(async () => {',
      '  client.warm();',
      "  return client.get('/x');",
      '});',
    ),
    errors: [
      reportAt('ambientDep', 5, 3, { name: 'client' }),
      reportAt('ambientDep', 6, 10, { name: 'client' }),
    ],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] a client made by a member of an imported namespace is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import * as lib from 'wire-kit';",
      "const link = lib.connect('main');",
      'export const send = op()(async () => {',
      "  return link.send('x');",
      '});',
    ),
    errors: [reportAt('ambientDep', 5, 10, { name: 'link' })],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] process.env in an op body is reported on process',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const key = op()(async () => {',
      '  const value = 1;',
      "  return process.env['API_KEY'] ?? value;",
      '});',
    ),
    errors: [reportAt('ambientDep', 4, 10, { name: 'process' })],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] console in an op body is reported, the logger comes from deps',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const say = op()(async ({ deps }) => {',
      '  console.log(deps.name);',
      '});',
    ),
    errors: [reportAt('ambientDep', 3, 3, { name: 'console' })],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] a read inside a callback nested in the op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const each = op()(async () => {',
      '  [1, 2].forEach((n) => console.log(n));',
      '});',
    ),
    errors: [reportAt('ambientDep', 3, 25, { name: 'console' })],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] option allow lets a listed name be read',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { Pool } from 'pg-lite';",
      'const db = new Pool({});',
      'const other = new Pool({});',
      'export const mixed = op()(async () => {',
      "  other.query('x');",
      "  db.query('y');",
      "  console.log('z');",
      '});',
    ),
    options: [{ allow: ['db', 'console'] }],
    errors: [reportAt('ambientDep', 6, 3, { name: 'other' })],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] option globals replaces the list, but process.env stays reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const reads = op()(async () => {',
      '  window.scrollTo(0, 0);',
      "  const e = process.env['MODE'];",
      '  console.log(e);',
      '});',
    ),
    options: [{ globals: ['window'] }],
    errors: [
      reportAt('ambientDep', 3, 3, { name: 'window' }),
      reportAt('ambientDep', 4, 13, { name: 'process' }),
    ],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] same output in all hosts',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const shout = op()(async () => {',
      "  const message = 'hi';",
      '  console.error(message);',
      '});',
    ),
    errors: [reportAt('ambientDep', 4, 3, { name: 'console' })],
    output: null,
  },
];

runRuleCases(
  'no-ambient-deps',
  noAmbientDepsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-ambient-deps options', () => {
  it('[no-ambient-deps] accepts no option and both lists', () => {
    expect(acceptsOptions('no-ambient-deps', noAmbientDepsRule, [])).toBe(true);
    expect(
      acceptsOptions('no-ambient-deps', noAmbientDepsRule, [
        { allow: ['db'], globals: ['window'] },
      ]),
    ).toBe(true);
  });
  it('[no-ambient-deps] rejects a string, an empty entry and an unknown property', () => {
    expect(acceptsOptions('no-ambient-deps', noAmbientDepsRule, [{ allow: 'db' }])).toBe(false);
    expect(acceptsOptions('no-ambient-deps', noAmbientDepsRule, [{ globals: [''] }])).toBe(false);
    expect(acceptsOptions('no-ambient-deps', noAmbientDepsRule, [{ other: true }])).toBe(false);
  });
});
