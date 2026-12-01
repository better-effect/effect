# Feature: migrate-cache keeps a memo out of an op body (T-1317)

The scenarios are also in the header of `packages/lint/test/rules/migrate-cache.spec.ts`; unit tests are generated from this description. CLI scenario: `packages/cli/test/codemod.spec.ts`; parity fixture: `tools/fixtures/lint-parity/migrate/{src,expected}/cache-hoist.ts`; catalogue row: `autoMemoHoist` in `migrate-cache`.

Why: after migrate-gen an Effect generator is an op body and a cache built there reads `await use(Cache.make...)`. Replacing only the inner call leaves `await use(memo(...))`: `memo` returns a plain function, not an op, and `no-handle-in-op-body` flags a handle made on every run. The memo must exist once, outside the op.

Rules of the rewrite:
- Shape handled: `const name = await use(Cache.make(...))` or `Cache.makeWith(...)` as a statement of an op body (the body function of `op(...)(fn)`; the callee `op` is found by its import from core or, when the import is not there yet, by its name).
- Hoistable when every name the memo text reads is bound outside the statement that holds the op (module scope), and `name` is free there. Then the declaration `const name = memo(...);` moves in front of that statement, the line leaves the op body, and the rest of the op keeps reading `name`. Report `autoMemoHoist` at the Cache call.
- Not hoistable (the memo reads a local, a parameter such as `deps`, or `name` is taken at module scope, or the declaration is not a `const` of one identifier): the `await use(...)` wrapper is dropped in place (`memo(...)` is not an op) with the normal `autoMemo`. The check rule then still reports the handle, which is the signal to build it in a `wire` factory by hand.
- The rewrite is idempotent: a second run over its output reports nothing.

## Hoist (T-1317)

```gherkin
@rule:migrate-cache @fix:auto @map:Cache.makeWith @T-1317 @router:src/secrets.ts:27
Scenario: a cache that reads only module names moves to module level
  Given `const cache = await use(Cache.makeWith((id) => load(id), {...}))` in an `op` body, `load` declared at module level
  When the rule runs with --fix
  Then it reports `autoMemoHoist` at the Cache call
  And `const cache = memo(...)` is placed before the statement that holds the op, with the memo options as for `autoMemo`
  And the declaration line is gone from the op body and `await use(cache('a'))` stays
```
```ts
const load = (id: string) => fetchOne(id);
const program = op()(async ({ use }) => {
  const cache = await use(Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: Duration.minutes(1) }));
  return await use(cache('a'));
});
```
```ts
const load = (id: string) => fetchOne(id);
const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: 60_000 });
const program = op()(async ({ use }) => {
  return await use(cache('a'));
});
```

```gherkin
@rule:migrate-cache @fix:auto @map:Cache.make @T-1317
Scenario: the op sits in a factory property of an exported object and the options span lines
  Given the op is the result of an arrow function that is a property of `export const wiring = { ... }`
  When the rule runs with --fix
  Then the memo is placed before the whole `export const` statement and its option lines use that statement's indent
```
```ts
export const wiring = {
  items: () =>
    op()(async ({ use }) => {
      const cache = await use(Cache.make({
        lookup: load,
        capacity: 8,
      }));
      return await use(cache('a'));
    }),
};
```
```ts
const cache = memo((k) => load(k), {
  key: (k) => k,
  capacity: 8,
});
export const wiring = {
  items: () =>
    op()(async ({ use }) => {
      return await use(cache('a'));
    }),
};
```

## Left in the op, wrapper dropped (T-1317)

```gherkin
@rule:migrate-cache @fix:auto @map:Cache.makeWith @T-1317 @router:src/secrets.ts:22
Scenario: a cache whose lookup reads a value of the op stays in the op
  Given the lookup reads `store`, a constant read from `deps` inside the op body
  When the rule runs with --fix
  Then it reports `autoMemo` (not `autoMemoHoist`) at the Cache call
  And the statement stays where it is and reads `const cache = memo(...)` (the `await use(...)` wrapper is gone)
```
```ts
const program = op()(async ({ use, deps }) => {
  const store = deps.store;
  const cache = await use(Cache.makeWith((id: string) => store.read(id), { capacity: 1 }));
  return await use(cache('a'));
});
```
```ts
const program = op()(async ({ use, deps }) => {
  const store = deps.store;
  const cache = memo((id: string) => store.read(id), { key: (id) => id, capacity: 1 });
  return await use(cache('a'));
});
```

```gherkin
@rule:migrate-cache @fix:auto @map:Cache.makeWith @T-1317
Scenario: the lookup reads the deps parameter itself
  Given the lookup calls `deps.store.read(id)`
  When the rule runs with --fix
  Then it reports `autoMemo` and the statement stays in the op without the `await use(...)` wrapper
```
```ts
const program = op()(async ({ use, deps }) => {
  const cache = await use(Cache.makeWith((id: string) => deps.store.read(id), { capacity: 1 }));
  return await use(cache('a'));
});
```
```ts
const program = op()(async ({ use, deps }) => {
  const cache = memo((id: string) => deps.store.read(id), { key: (id) => id, capacity: 1 });
  return await use(cache('a'));
});
```

```gherkin
@rule:migrate-cache @fix:auto @map:Cache.make @T-1317
Scenario: the name is already taken at module level, or the declaration is not a plain const
  Given a module-level `cache` next to the op, and in a second op `let cache = await use(Cache.make(...))`
  When the rule runs with --fix
  Then both are reported `autoMemo` and nothing moves
```
```ts
const cache = new Map<string, string>();
const first = op()(async ({ use }) => {
  const cache = await use(Cache.make({ lookup: load, capacity: 2 }));
  return await use(cache('a'));
});
const second = op()(async ({ use }) => {
  let table = await use(Cache.make({ lookup: load, capacity: 2 }));
  return await use(table('a'));
});
```
```ts
const cache = new Map<string, string>();
const first = op()(async ({ use }) => {
  const cache = memo((k) => load(k), { key: (k) => k, capacity: 2 });
  return await use(cache('a'));
});
const second = op()(async ({ use }) => {
  let table = memo((k) => load(k), { key: (k) => k, capacity: 2 });
  return await use(table('a'));
});
```

```gherkin
@rule:migrate-cache @fix:auto @map:Cache.make @T-1317
Scenario: a cache used as an expression inside an op loses the wrapper
  Given `return await use(Cache.make({ lookup: load }))` in an op body
  When the rule runs with --fix
  Then it reports `autoMemo` and the expression becomes `memo(...)` (a memo is not an op, so `use` is not applied to it)
```
```ts
const program = op()(async ({ use }) => {
  return await use(Cache.make({ lookup: load }));
});
```
```ts
const program = op()(async ({ use }) => {
  return memo((k) => load(k), { key: (k) => k });
});
```

## Idempotent and unchanged (T-1317)

```gherkin
@rule:migrate-cache @fix:none @T-1317
Scenario: the output of the rewrite is clean
  Given the hoisted form (`const cache = memo(...)` at module level, the op reads `cache`) and the in-place form
  When the rule runs
  Then there is no report and the text does not change
```
```ts
const cache = memo((k) => load(k), { key: (k) => k });
const program = op()(async ({ use }) => await use(cache('a')));
```

```gherkin
@rule:migrate-cache @fix:none @T-1317
Scenario: an await use of a call that is not a cache construction is left alone
  Given `await use(fetchOne('a'))` in an op body
  When the rule runs
  Then there is no report and the text does not change
```
```ts
const program = op()(async ({ use }) => {
  const one = await use(fetchOne('a'));
  return one;
});
```
