# T-1335: a cache read over a lookup without parameters is a call without a key

Task T-1335 (found by the router upgrade T-852, run 2). The scenarios are also in the header of `packages/lint/test/rules/migrate-cache.spec.ts`. CLI scenario: `packages/cli/test/codemod-cache-keyless.spec.ts`; parity fixture: `tools/fixtures/lint-parity/migrate/{src,expected}/cache-keyless.ts`. The scenarios use `Cache`, `Duration`, `Effect`, `Exit` imported from effect, as the Background says.

Why: the migrated `memo(() => load())` takes no argument and its entry key is `undefined` (H7 cache contract: a single op is written `memo(() => op)`). The rewrite of `Cache.get(cache, 'active')` to `cache('active')` therefore does not type-check (TS2554, expected 0 arguments); the same holds for `cache.invalidate('active')` (the key type is `undefined`).

Rules of the rewrite:
- The cache name is resolved to its construction in the same file: `const name = Cache.makeWith(lookup, ...)` or `Cache.make({ lookup, ... })`, also under `yield*` or `await use(...)`. When that lookup is an arrow function or function expression with no parameters, the key argument of `Cache.get` and `Cache.invalidate` is dropped: `cache()` and `cache.invalidate()`. Same message ids as before (`autoCacheGet`, `autoCacheMember`).
- Only a key that cannot have a side effect is dropped (a literal, an identifier, a plain member access, a template without substitutions). Any other key expression (a call, an operator) on a key-less lookup is reported `fallbackCacheMember` and left unchanged.
- Lookups with a parameter (even an unused one), function references (wrapped as `(k) => ref(k)`) and caches whose construction is not in this file keep the key: `cache(key)`.
- Why one entry is right: a lookup that ignores its key returns the same load for every key, so the Effect cache held one entry per key only by accident; the memo holds one entry. This matches the H7 contract and needs no invented parameter type.
- Idempotent: the output has no `Cache.` call left to rewrite.

## Key dropped (T-1335)

```gherkin
@rule:migrate-cache @fix:auto @map:Cache.get @T-1335 @router:src/targets.ts:133
Scenario: Cache.get over a key-less lookup becomes a call without arguments
  Given `const cache = Cache.makeWith(() => queryRows(), {...})` and `Cache.get(cache, 'active')` in one file
  When the rule runs with --fix
  Then it reports `autoMemo` at the construction and `autoCacheGet` at the read
  And the output is `memo(() => queryRows(), {...})` and `cache()`
```
```ts
const cache = Cache.makeWith(() => queryRows(), { capacity: 1 });
const rows = Cache.get(cache, 'active');
```
```ts
const cache = memo(() => queryRows(), { capacity: 1 });
const rows = cache();
```

```gherkin
@rule:migrate-cache @fix:auto @map:Cache.make @map:Cache.invalidate @T-1335
Scenario: Cache.make with a key-less lookup property, read through yield star and invalidated
  Given `Cache.make({ lookup: () => queryRows() })` built with `yield*` and read with a constant key
  When the rule runs with --fix
  Then `Cache.get` becomes `cache()` and `Cache.invalidate(cache, 'active')` becomes `cache.invalidate()`
```
```ts
function* build() {
  const cache = yield* Cache.make({ lookup: () => queryRows(), capacity: 1 });
  Cache.invalidate(cache, 'active');
  return yield* Cache.get(cache, 'active');
}
```
```ts
function* build() {
  const cache = memo(() => queryRows(), { capacity: 1 });
  cache.invalidate();
  return yield* cache();
}
```

```gherkin
@rule:migrate-cache @fix:auto @map:Cache.get @T-1335
Scenario: an identifier or member key is dropped too
  Given a key-less lookup and the reads `Cache.get(cache, id)` and `Cache.get(cache, cfg.name)`
  When the rule runs with --fix
  Then both become `cache()`
```
```ts
const cache = Cache.makeWith(() => queryRows(), { capacity: 1 });
Cache.get(cache, id);
Cache.get(cache, cfg.name);
```
```ts
const cache = memo(() => queryRows(), { capacity: 1 });
cache();
cache();
```

## Key kept (T-1335)

```gherkin
@rule:migrate-cache @fix:auto @map:Cache.get @T-1335
Scenario: a lookup with a parameter, a function reference, or a cache from elsewhere keeps the key
  Given `Cache.makeWith((id) => load(id), ...)`, `Cache.make({ lookup: load })` and a cache `other` that is not constructed in the file
  When the rule runs with --fix
  Then `Cache.get` of each becomes `cache(key)` with the key as written
```
```ts
const byId = Cache.makeWith((id: string) => load(id), { capacity: 4 });
const byRef = Cache.make({ lookup: load, capacity: 4 });
Cache.get(byId, 'a');
Cache.get(byRef, 'b');
Cache.get(other, 'c');
```
```ts
const byId = memo((id: string) => load(id), { key: (id) => id, capacity: 4 });
const byRef = memo((k) => load(k), { key: (k) => k, capacity: 4 });
byId('a');
byRef('b');
other('c');
```

## Not rewritten (T-1335)

```gherkin
@rule:migrate-cache @fix:none @map:Cache.get @T-1335
Scenario: a key that is a call on a key-less lookup is reported and left (exceptional)
  Given a key-less lookup and `Cache.get(cache, nextKey())`
  When the rule runs with --fix
  Then it reports `fallbackCacheMember` at the read and the read text does not change (dropping the key would drop the call)
```
```ts
const cache = Cache.makeWith(() => queryRows(), { capacity: 1 });
Cache.get(cache, nextKey());
```
```ts
const cache = memo(() => queryRows(), { capacity: 1 });
Cache.get(cache, nextKey());
```

Unit tests are generated from this BDD description.
