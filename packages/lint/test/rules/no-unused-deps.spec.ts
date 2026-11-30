/*
# Feature: yagni-effect/no-unused-deps (packages/lint, src/rules/no-unused-deps.ts)

Task T-1134 (H7 re-plan wave 12). Catalogue row `no-unused-deps` (lint-and-tooling-plan §3.2c #59, from T-1120): severity warn, needs syntax-subset, fix `suggestion`, engine L1, status backlog. Registration and preset placement happen in T-1139, so this feature only covers the rule itself. Why: G8 EA-07 (interface segregation), Q-LT-25 (warn proposed). Unit tests are generated from this BDD description.

An op says which deps it needs in its spec: `op<{ deps: { db: Db; clock: Clock } }>()(body)`. Every caller of `run` has to provide each declared dep. When the body never reads one of them, the spec asks for more than the op uses. The rule finds such deps and suggests removing them from the spec.

Message ids and texts (catalogue row, "what is wrong. Fix: how"):
- `unusedDep`: "The spec of this op declares a dep that its body never reads, so every caller has to provide something the op does not use. Fix: remove the dep from the spec, or read it from `deps`." No data. Reported on the key of the dep in the spec type literal, once per unused dep. The same message id names the suggestion.

Rule contract:
- Judged: a call `op<Spec>()(body)` where `op` is the value import of `op` from `@better-effect/core` (an alias import counts), `Spec` is a type literal written in place, its `deps` member is a type literal written in place, and `body` is a function (arrow or function expression).
- A dep is read when the body reaches it by name: `deps.db`, `deps['db']`, a destructured key (`{ deps: { db } }` in the parameter, `const { db } = deps` in the body), through an alias (`{ deps: d }` then `d.db`) or through a context parameter (`ctx.deps.db`, `const { db } = ctx.deps`).
- Silent for the whole op (every dep counts as read): `deps` (or the context) is used in any other way, for example passed whole to a call, spread, indexed by a computed key that is not a string literal, or collected by a rest element; and a body that reaches `use` (destructured or `ctx.use`), because `use(sub)` hands the declared deps on to the sub-op and the syntax does not show which ones it needs.
- Not judged (syntax-subset): a spec or a `deps` member given by a named type, an intersection or any other type that is not a literal written in place; an `op()` call without a type argument; a body that is not a function; an `op` that is not imported from `@better-effect/core`. Shadowing of names inside the body is not tracked.
- Suggestion `unusedDep` (never an autofix): removes the member from the `deps` type literal. A member followed by another member is removed up to the start of the next one; the last member is removed from the end of the previous member's type, keeping that member's separator; the only member turns the literal into `{}`.
- Syntax only; identical in oxlint, ESLint 10 and rslint. No options.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the output of each suggestion in report order). Positions are 1-based line:column.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-unused-deps` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
```

```gherkin
@rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
Scenario: a dep the body never reads is reported on its key, the suggestion removes it
  Given the source below
  When the rule runs
  Then it reports `unusedDep` at 4:42 covering "clock"
  And the suggestion gives the second block
```
```ts
import { op } from '@better-effect/core';
interface Db { read(): Promise<string> }
interface Clock { now(): number }
export const load = op<{ deps: { db: Db; clock: Clock } }>()(async function load({ deps }) {
  return deps.db.read();
});
```
```ts
import { op } from '@better-effect/core';
interface Db { read(): Promise<string> }
interface Clock { now(): number }
export const load = op<{ deps: { db: Db } }>()(async function load({ deps }) {
  return deps.db.read();
});
```

```gherkin
@rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
Scenario: a destructured parameter reads only the keys it names; a member followed by another member is removed up to the next one
  Given the source below
  When the rule runs
  Then it reports `unusedDep` at 6:5 covering "db"
  And the suggestion gives the second block
```
```ts
import { op } from '@better-effect/core';
interface Db { read(): Promise<string> }
interface Clock { now(): number }
export const stamp = op<{
  deps: {
    db: Db;
    clock: Clock;
  };
}>()(async ({ deps: { clock } }) => clock.now());
```
```ts
import { op } from '@better-effect/core';
interface Db { read(): Promise<string> }
interface Clock { now(): number }
export const stamp = op<{
  deps: {
    clock: Clock;
  };
}>()(async ({ deps: { clock } }) => clock.now());
```

```gherkin
@rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
Scenario: an alias of deps, a destructuring in the body and a bracket read with a string count as reads
  Given the source below
  When the rule runs
  Then it reports `unusedDep` at 3:60 covering "mail"
  And the suggestion gives the second block, where the last member is removed and the separator before it is kept
```
```ts
import { op } from '@better-effect/core';
type Port = { send(text: string): void };
export const notify = op<{ deps: { log: Port; audit: Port; mail: Port; } }>()(async ({ deps: d, signal }) => {
  const { log } = d;
  log.send(String(signal.aborted));
  d['audit'].send('done');
});
```
```ts
import { op } from '@better-effect/core';
type Port = { send(text: string): void };
export const notify = op<{ deps: { log: Port; audit: Port; } }>()(async ({ deps: d, signal }) => {
  const { log } = d;
  log.send(String(signal.aborted));
  d['audit'].send('done');
});
```

```gherkin
@rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
Scenario: a context parameter reads deps through `ctx.deps`, with the alias import `op as build`
  Given the source below
  When the rule runs
  Then it reports `unusedDep` at 3:51 covering "cache"
  And the suggestion gives the second block
```
```ts
import { op as build } from '@better-effect/core';
type Store = { get(key: string): string };
export const read = build<{ deps: { store: Store; cache: Store } }>()(async (ctx) => {
  const { store } = ctx.deps;
  return ctx.now() > 0 ? store.get('a') : ctx.deps.store.get('b');
});
```
```ts
import { op as build } from '@better-effect/core';
type Store = { get(key: string): string };
export const read = build<{ deps: { store: Store } }>()(async (ctx) => {
  const { store } = ctx.deps;
  return ctx.now() > 0 ? store.get('a') : ctx.deps.store.get('b');
});
```

```gherkin
@rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
Scenario: exceptional, a body without a context parameter leaves every dep unread; the only member turns the literal into `{}`
  Given the source below
  When the rule runs
  Then it reports `unusedDep` at 3:34 covering "store"
  And the suggestion gives the second block
  And with two unread deps each one is reported with its own suggestion
```
```ts
import { op } from '@better-effect/core';
type Store = { get(key: string): string };
export const ping = op<{ deps: { store: Store } }>()(async () => 'pong');
```
```ts
import { op } from '@better-effect/core';
type Store = { get(key: string): string };
export const ping = op<{ deps: {} }>()(async () => 'pong');
```

```gherkin
@rule:no-unused-deps @catalogue:59 @fix:none @G8-EA-07
Scenario: valid, every declared dep is read
  Given an op whose body reads each dep through `deps.x`, a destructured key and an alias
  When the rule runs
  Then it reports nothing
```

```gherkin
@rule:no-unused-deps @catalogue:59 @fix:none @G8-EA-07
Scenario: valid, deps used whole are silent: passed to a call, spread, indexed by a computed key, collected by a rest element, or the context passed whole
  Given ops that hand `deps` or the context on as a whole
  When the rule runs
  Then it reports nothing, because the syntax does not show which deps the receiver reads
```

```gherkin
@rule:no-unused-deps @catalogue:59 @fix:none @G8-EA-07
Scenario: valid, a body that reaches `use` is silent, because `use(sub)` hands the declared deps on to the sub-op
  Given an op body that destructures `use`, and one that calls `ctx.use`
  When the rule runs
  Then it reports nothing
```

```gherkin
@rule:no-unused-deps @catalogue:59 @fix:none @G8-EA-07
Scenario: valid, not judged (syntax-subset): a spec or deps from a named type or an intersection, `op()` without a type argument, a body that is not a function, an `op` not imported from core
  Given those sources
  When the rule runs
  Then it reports nothing
```

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noUnusedDepsRule } from '../../src/rules/no-unused-deps.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const removal = (line: number, column: number, output: string): ExpectedReport => ({
  ...reportAt('unusedDep', line, column),
  suggestions: [{ messageId: 'unusedDep', output }],
});

const OP = "import { op } from '@better-effect/core';";
const DB = 'interface Db { read(): Promise<string> }';
const CLOCK = 'interface Clock { now(): number }';
const STORE = 'type Store = { get(key: string): string };';

const valid: ValidCase[] = [
  // @rule:no-unused-deps @catalogue:59 @fix:none @G8-EA-07
  {
    name: '[no-unused-deps] valid, every declared dep is read',
    code: lines(
      OP,
      DB,
      CLOCK,
      STORE,
      'export const a = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps }) => deps.clock.now() + (await deps.db.read()).length);',
      'export const b = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps: { db, clock: c } }) => c.now() + (await db.read()).length);',
      "export const c = op<{ deps: { store: Store; 'clock': Clock } }>()(async function c({ deps: d }) {",
      '  const { clock } = d;',
      "  return clock.now() + d.store.get('k').length;",
      '});',
    ),
  },
  // @rule:no-unused-deps @catalogue:59 @fix:none @G8-EA-07
  {
    name: '[no-unused-deps] valid, deps used whole are silent: passed to a call, spread, indexed by a computed key, collected by a rest element, or the context passed whole',
    code: lines(
      OP,
      DB,
      CLOCK,
      'declare function helper(value: unknown): number;',
      'declare const key: "db" | "clock";',
      'export const a = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps }) => helper(deps));',
      'export const b = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps }) => helper({ ...deps }));',
      'export const c = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps }) => helper(deps[key]));',
      'export const d = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps: { db, ...rest } }) => helper([db, rest]));',
      'export const e = op<{ deps: { db: Db; clock: Clock } }>()(async (ctx) => helper(ctx));',
      'export const f = op<{ deps: { db: Db; clock: Clock } }>()(async ({ fail, ...rest }) => helper([fail, rest]));',
      'export const g = op<{ deps: { db: Db; clock: Clock } }>()(async (ctx) => helper(ctx.deps));',
      'export const h = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps }) => { const all = deps; return helper(all); });',
    ),
  },
  // @rule:no-unused-deps @catalogue:59 @fix:none @G8-EA-07
  {
    name: '[no-unused-deps] valid, a body that reaches `use` is silent, because `use(sub)` hands the declared deps on to the sub-op',
    code: lines(
      OP,
      DB,
      CLOCK,
      'declare const sub: () => Promise<number>;',
      'export const a = op<{ deps: { db: Db; clock: Clock } }>()(async ({ use }) => use(sub as never));',
      'export const b = op<{ deps: { db: Db; clock: Clock } }>()(async (ctx) => ctx.use(sub as never));',
    ),
  },
  // @rule:no-unused-deps @catalogue:59 @fix:none @G8-EA-07
  {
    name: '[no-unused-deps] valid, not judged (syntax-subset): a spec or deps from a named type or an intersection, `op()` without a type argument, a body that is not a function, an `op` not imported from core',
    code: lines(
      OP,
      DB,
      CLOCK,
      'type AppDeps = { db: Db; clock: Clock };',
      'type Spec = { deps: AppDeps };',
      'declare const handler: () => Promise<number>;',
      'export const a = op<{ deps: AppDeps }>()(async () => 1);',
      'export const b = op<Spec>()(async () => 1);',
      'export const c = op<{ deps: { db: Db } & { clock: Clock } }>()(async () => 1);',
      'export const d = op()(async () => 1);',
      'export const e = op<{ deps: { db: Db } }>()(handler);',
      'declare function local<S>(): (body: () => Promise<number>) => S;',
      'export const f = local<{ deps: { db: Db } }>()(async () => 1);',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
  {
    name: '[no-unused-deps] a dep the body never reads is reported on its key, the suggestion removes it',
    code: lines(
      OP,
      DB,
      CLOCK,
      'export const load = op<{ deps: { db: Db; clock: Clock } }>()(async function load({ deps }) {',
      '  return deps.db.read();',
      '});',
    ),
    errors: [
      removal(
        4,
        42,
        lines(
          OP,
          DB,
          CLOCK,
          'export const load = op<{ deps: { db: Db } }>()(async function load({ deps }) {',
          '  return deps.db.read();',
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
  {
    name: '[no-unused-deps] a destructured parameter reads only the keys it names; a member followed by another member is removed up to the next one',
    code: lines(
      OP,
      DB,
      CLOCK,
      'export const stamp = op<{',
      '  deps: {',
      '    db: Db;',
      '    clock: Clock;',
      '  };',
      '}>()(async ({ deps: { clock } }) => clock.now());',
    ),
    errors: [
      removal(
        6,
        5,
        lines(
          OP,
          DB,
          CLOCK,
          'export const stamp = op<{',
          '  deps: {',
          '    clock: Clock;',
          '  };',
          '}>()(async ({ deps: { clock } }) => clock.now());',
        ),
      ),
    ],
    output: null,
  },
  // @rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
  {
    name: '[no-unused-deps] an alias of deps, a destructuring in the body and a bracket read with a string count as reads',
    code: lines(
      OP,
      'type Port = { send(text: string): void };',
      'export const notify = op<{ deps: { log: Port; audit: Port; mail: Port; } }>()(async ({ deps: d, signal }) => {',
      '  const { log } = d;',
      '  log.send(String(signal.aborted));',
      "  d['audit'].send('done');",
      '});',
    ),
    errors: [
      removal(
        3,
        60,
        lines(
          OP,
          'type Port = { send(text: string): void };',
          'export const notify = op<{ deps: { log: Port; audit: Port; } }>()(async ({ deps: d, signal }) => {',
          '  const { log } = d;',
          '  log.send(String(signal.aborted));',
          "  d['audit'].send('done');",
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
  {
    name: '[no-unused-deps] a context parameter reads deps through `ctx.deps`, with the alias import `op as build`',
    code: lines(
      "import { op as build } from '@better-effect/core';",
      STORE,
      'export const read = build<{ deps: { store: Store; cache: Store } }>()(async (ctx) => {',
      '  const { store } = ctx.deps;',
      "  return ctx.now() > 0 ? store.get('a') : ctx.deps.store.get('b');",
      '});',
    ),
    errors: [
      removal(
        3,
        51,
        lines(
          "import { op as build } from '@better-effect/core';",
          STORE,
          'export const read = build<{ deps: { store: Store } }>()(async (ctx) => {',
          '  const { store } = ctx.deps;',
          "  return ctx.now() > 0 ? store.get('a') : ctx.deps.store.get('b');",
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
  {
    name: '[no-unused-deps] exceptional, a body without a context parameter leaves every dep unread; the only member turns the literal into `{}`',
    code: lines(
      OP,
      STORE,
      "export const ping = op<{ deps: { store: Store } }>()(async () => 'pong');",
    ),
    errors: [
      removal(
        3,
        34,
        lines(OP, STORE, "export const ping = op<{ deps: {} }>()(async () => 'pong');"),
      ),
    ],
    output: null,
  },
  // @rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
  {
    name: '[no-unused-deps] exceptional, two unread deps are each reported with their own suggestion',
    code: lines(
      OP,
      STORE,
      'export const ping = op<{ deps: { a: Store; b: Store } }>()(async ({ signal }) => String(signal.aborted));',
    ),
    errors: [
      removal(
        3,
        34,
        lines(
          OP,
          STORE,
          'export const ping = op<{ deps: { b: Store } }>()(async ({ signal }) => String(signal.aborted));',
        ),
      ),
      removal(
        3,
        44,
        lines(
          OP,
          STORE,
          'export const ping = op<{ deps: { a: Store } }>()(async ({ signal }) => String(signal.aborted));',
        ),
      ),
    ],
    output: null,
  },
];

runRuleCases(
  'no-unused-deps',
  noUnusedDepsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
