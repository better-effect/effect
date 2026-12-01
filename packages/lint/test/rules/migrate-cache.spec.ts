/*
# Feature: yagni-effect/migrate-cache (packages/lint, src/rules/migrate-cache.ts)

Task T-765 (phase 3 re-plan; supersedes T-334, which was suggest-only). Rule kind: migration. Mode: syntax. Fix: automatic everywhere (MG-11, D-49 a, D-23 a); members and TTL shapes without a counterpart are reported as fallbacks and left unchanged. Rule name in configs: `@better-effect/migrate-cache`.

Target (C-MEMO, `ai-plans/bdd/cache/memo.feature.md`, `invalidate.feature.md`): `memo(factory, { key, ttl, capacity, shareInFlight })` from `@better-effect/cache`; it takes an op factory `(...args) => op` and returns the same shape.
- The entry identity is `key(...args)` (a string or number). A factory without arguments needs no `key` (its key is a constant).
- `ttl` is a number or `(result, key) => number` over a Result (`{ kind: 'ok', value }`, `{ kind: 'failure', error }` or another kind, told apart by `kind`), NOT an Outcome and not an Exit. A value of 0 means "deliver but do not store". With no `ttl` the default is Infinity for every completed result, failures included, which is Effect's default (CF-13).
- Defaults: capacity 1000 with least-recently-used eviction; `shareInFlight` true. They are omitted when the old call did not give them.
- The handle has `invalidate(key)`, `clear()` and `peek(key)`; set and refresh do not exist.

Rewrites:
- `Cache.makeWith(lookup, { capacity, timeToLive })` and `Cache.make({ lookup, capacity, timeToLive })` become `memo((k) => lookup(k), { key: (k) => k, capacity, ttl })`. A lookup written as an arrow function is copied as written; a lookup that is a function reference is wrapped `(k) => lookup(k)`; a lookup without parameters gets no `key`.
- The TTL body is rewritten over the Result: `Exit.isSuccess(exit)` becomes `result.kind === 'ok'`, `exit.value` becomes `result.value`, `Duration.millis(n)` and other constructors become milliseconds, `Duration.zero` becomes `0`. A constant TTL becomes a number (`ttl: 60_000`). A TTL that is an identifier of a number (converted by migrate-time) is copied.
- The whole expression `yield* Cache.makeWith(...)` is replaced by the `memo(...)` call (the construction is no longer effectful, so no `yield*` remains).
- `Cache.get(cache, key)` becomes the call `cache(key)`; inside a generator only the operand is rewritten and migrate-gen later wraps it in `await use(...)`.
- `Cache.invalidate(c, k)` becomes `c.invalidate(k)`; `Cache.invalidateAll(c)` becomes `c.clear()`.
- A TTL that picks failures by the error's tag reads them by `name` (T-1175, SP-16): `exit.cause._tag === 'Fail'` becomes `result.kind === 'failure'` (`!==` stays `!==`) and `exit.cause.error._tag` becomes `result.error.name`; the comparison operator and the operand order stay. Any other cause tag, or any other member of `exit.cause` or of the error, is a fallback (`fallbackTtl`).
- A TTL that reads `exit.cause` or other Exit members, or that is an identifier of a function (its body cannot be inspected), is reported (`fallbackTtl`). `Cache.refresh` and `Cache.set` have no counterpart (`fallbackCacheMember`).
- Option `memoExports` (T-1188, T-1000 part 3; type `RuleHints` of `@better-effect/lint`): `{ memoExports?: string[] }`, default none; the CLI importer scan (T-1186) fills it with the names of cache constructions that another module exports and this file reads. A listed name read as `yield* name` (or, after migrate-gen, as `await use(name)`) becomes the plain name `name`, exactly as when the construction sits in the same file (T-887): the memoised function is not an op, so later `cache(key)` is the op that runs (`await use(cache(key))`). Any other use of a listed name (a call `name(key)`, passing it on) is left as written, and an unlisted name is never touched. Entries are strings, other keys and shapes are a schema error. The rule never reads other files.
- Imports are not edited here (D-YE-06). Guide anchor `#cache-memo`.

Message ids and texts (what is wrong, then Fix):
- `autoMemo`: "Effect's cache object becomes a memoised factory. Fix: use `memo(factory, { key, ttl, capacity })`; the TTL reads a Result (`result.kind`), not an Exit."
- `autoCacheGet`: "`Cache.get` is a call of the memoised function. Fix: call `cache(key)`."
- `autoCacheMember`: "Cache maintenance is a member of the memoised function. Fix: call `cache.invalidate(key)` or `cache.clear()`."
- `fallbackTtl`: "This TTL reads more than the Result of the load. Fix: write `ttl: (result, key) => ms` by hand using `result.kind`, `result.value` or `result.error`."
- `fallbackCacheMember`: "`set` and `refresh` have no counterpart on `memo`. Fix: call `invalidate(key)` and then the memoised function, or drop the call."

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-cache` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Cache`, `Duration`, `Effect`, `Exit` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @D-49 @map:Cache.makeWith @pr55:src/secrets.ts:25
Scenario: makeWith with a success-only TTL
  Given the source below
  When the rule runs with --fix
  Then it reports `autoMemo` at 2:19 and the output is the second block
  And `yield*` is gone, `key` is built from the single lookup parameter, the capacity is kept
  And the TTL reads the Result: `Exit.isSuccess(exit)` is `result.kind === 'ok'`, `Duration.zero` is `0`
```
```ts
function* build() {
  const cache = yield* Cache.makeWith((id: string) => lookup(id), {
    capacity: 1,
    timeToLive: (exit) => (Exit.isSuccess(exit) && exit.value ? Duration.millis(ms) : Duration.zero),
  });
  return cache;
}
```
```ts
function* build() {
  const cache = memo((id: string) => lookup(id), {
    key: (id) => id,
    capacity: 1,
    ttl: (result) => (result.kind === 'ok' && result.value ? ms : 0),
  });
  return cache;
}
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @map:Cache.makeWith @pr55:src/targets.ts:117
Scenario: makeWith with a lookup that takes no arguments
  Given a lookup `() => queryActive(config)` and a TTL that keeps only successes
  When the rule runs with --fix
  Then no `key` option is produced (a factory without arguments needs none)
```
```ts
function* build() {
  const cache = yield* Cache.makeWith(() => queryActive(config), {
    capacity: 1,
    timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.millis(config.cacheMs) : Duration.zero),
  });
  return cache;
}
```
```ts
function* build() {
  const cache = memo(() => queryActive(config), {
    capacity: 1,
    ttl: (result) => (result.kind === 'ok' ? config.cacheMs : 0),
  });
  return cache;
}
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @map:Cache.make
Scenario: make with a constant TTL
  Given the source below, with a lookup that is a function reference
  When the rule runs with --fix
  Then the lookup is wrapped as `(k) => lookup(k)` and the string TTL of the simple form becomes a number
```
```ts
const c = Cache.make({ lookup, capacity: 10, timeToLive: '1 minute' });
```
```ts
const c = memo((k) => lookup(k), { key: (k) => k, capacity: 10, ttl: 60_000 });
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @map:Cache.make
Scenario: make with a Duration constructor TTL and without capacity
  Given `timeToLive: Duration.seconds(30)` and no capacity
  When the rule runs with --fix
  Then `capacity` is omitted (the default applies) and the TTL is `30_000`
```
```ts
const c = Cache.make({ lookup, timeToLive: Duration.seconds(30) });
```
```ts
const c = memo((k) => lookup(k), { key: (k) => k, ttl: 30_000 });
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @map:Cache.makeWith @pr55:src/targets.ts:117
Scenario: a lookup that is a function reference and a TTL function with a constant body
  Given the lookup is a reference such as `queryActive`
  When the rule runs with --fix
  Then the lookup is wrapped as `(k) => queryActive(k)` and the Duration constructor in the TTL body becomes milliseconds
```
```ts
Cache.makeWith(queryActive, { capacity: 1, timeToLive: () => Duration.minutes(1) });
```
```ts
memo((k) => queryActive(k), { key: (k) => k, capacity: 1, ttl: () => 60_000 });
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @map:Cache.makeWith
Scenario: a TTL given as a constant that migrate-time already made a number
  Given `timeToLive` is the identifier `TTL_MS`, a numeric constant
  When the rule runs with --fix
  Then the identifier is copied as the TTL
```
```ts
const TTL_MS = 5_000;
const c = Cache.makeWith((id: string) => load(id), { capacity: 2, timeToLive: TTL_MS });
```
```ts
const TTL_MS = 5_000;
const c = memo((id: string) => load(id), { key: (id) => id, capacity: 2, ttl: TTL_MS });
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @map:Cache.get @pr55:src/targets.ts:128
Scenario: Cache.get becomes a call of the memoised function
  Given `Cache.get(cache, 'active')`
  When the rule runs with --fix
  Then it reports `autoCacheGet` and the output is `cache('active')`
```
```ts
Cache.get(cache, 'active');
```
```ts
cache('active');
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @map:Cache.get @pr55:src/secrets.ts:38
Scenario: Cache.get with a computed key expression
  Given the key is a member expression
  When the rule runs with --fix
  Then the key text is copied unchanged
```
```ts
Cache.get(cache, config.signatureSecretArn);
```
```ts
cache(config.signatureSecretArn);
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @map:Cache.get
Scenario: Cache.get as the operand of yield star in a generator
  Given `yield* Cache.get(cache, k)` inside a generator
  When the rule runs with --fix
  Then only the operand is rewritten and migrate-gen wraps it later
```
```ts
function* read(k: string) {
  return yield* Cache.get(cache, k);
}
```
```ts
function* read(k: string) {
  return yield* cache(k);
}
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @map:Cache.invalidate @map:Cache.invalidateAll
Scenario: invalidate and invalidateAll become members of the memoised function
  Given one call of each
  When the rule runs with --fix
  Then each reports `autoCacheMember`; `invalidate(c, k)` becomes `c.invalidate(k)` and `invalidateAll(c)` becomes `c.clear()`
```
```ts
Cache.invalidate(c, k);
Cache.invalidateAll(c);
```
```ts
c.invalidate(k);
c.clear();
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @T-882 @map:Cache.makeWith
Scenario: makeWith with a TTL that reads the exit tag and returns duration strings
  Given a lookup arrow with one typed parameter, `capacity`, `requireServicesAt: 'lookup'` and `timeToLive: (exit) => (exit._tag === 'Success' ? '1 minute' : '0 seconds')`
  When the rule runs with --fix
  Then it reports `autoMemo` at 2:15 and the output is the second block
  And the exit tag test `exit._tag === 'Success'` becomes `result.kind === 'ok'`, the duration strings become milliseconds (`60_000`, `0`)
  And `requireServicesAt` is dropped (services flow through the op), so the call is no longer an Effect and consumers see a memoised function
```
```ts
const cache = Cache.makeWith((id: string) => load(id), { capacity: 16, timeToLive: (exit) => (exit._tag === 'Success' ? '1 minute' : '0 seconds'), requireServicesAt: 'lookup' });
```
```ts
const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 16, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) });
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @T-882 @map:Cache.makeWith
Scenario: makeWith with a TTL that tests the Failure tag
  Given `timeToLive: (exit) => (exit._tag === 'Failure' ? Duration.seconds(5) : Duration.minutes(1))`
  When the rule runs with --fix
  Then it reports `autoMemo` at 2:15 and the tag test `exit._tag === 'Failure'` becomes `result.kind !== 'ok'`
  And the Duration constructors become milliseconds
```
```ts
const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (exit._tag === 'Failure' ? Duration.seconds(5) : Duration.minutes(1)) });
```
```ts
const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind !== 'ok' ? 5_000 : 60_000) });
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @T-1166 @map:Cache.makeWith
Scenario: makeWith with a TTL that negates the success test
  Given `timeToLive: (exit) => (!Exit.isSuccess(exit) ? Duration.seconds(5) : Duration.minutes(1))`
  When the rule runs with --fix
  Then it reports `autoMemo` at 2:15 and the negated test becomes `result.kind !== 'ok'` as one comparison, never `!result.kind === 'ok'`
  And the Duration constructors become milliseconds
```
```ts
const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (!Exit.isSuccess(exit) ? Duration.seconds(5) : Duration.minutes(1)) });
```
```ts
const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind !== 'ok' ? 5_000 : 60_000) });
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @T-1166 @map:Cache.makeWith
Scenario: makeWith with a TTL that uses the loose not-equal on the Failure tag
  Given `timeToLive: (exit) => (exit._tag != 'Failure' ? Duration.minutes(1) : Duration.zero)`
  When the rule runs with --fix
  Then it reports `autoMemo` at 2:15 and "not a failure" becomes `result.kind === 'ok'`
  And the Duration constructors become milliseconds
```
```ts
const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (exit._tag != 'Failure' ? Duration.minutes(1) : Duration.zero) });
```
```ts
const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) });
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @T-1175 @SP-16 @map:Cache.makeWith
Scenario: makeWith with a TTL that picks a failure by the tag of its error
  Given `timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause._tag === 'Fail' && exit.cause.error._tag === 'NotFound' ? Duration.seconds(5) : Duration.minutes(1))`
  When the rule runs with --fix
  Then it reports `autoMemo` at 2:15
  And `exit.cause._tag === 'Fail'` becomes `result.kind === 'failure'` and `exit.cause.error._tag` becomes `result.error.name`, so the failure is picked by `name`
  And the Failure tag test and the Duration constructors convert as in the neighbouring scenarios
```
```ts
const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause._tag === 'Fail' && exit.cause.error._tag === 'NotFound' ? Duration.seconds(5) : Duration.minutes(1)) });
```
```ts
const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind !== 'ok' && result.kind === 'failure' && result.error.name === 'NotFound' ? 5_000 : 60_000) });
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @T-1175 @SP-16 @map:Cache.makeWith
Scenario: makeWith with a TTL that compares the error tag loosely and with the literal first
  Given `timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause._tag !== 'Fail' ? 0 : 'NotFound' == exit.cause.error._tag ? 1000 : 60000)`
  When the rule runs with --fix
  Then it reports `autoMemo` at 2:15
  And `exit.cause._tag !== 'Fail'` becomes `result.kind !== 'failure'` and `'NotFound' == exit.cause.error._tag` becomes `'NotFound' == result.error.name` (operator and operand order unchanged)
```
```ts
const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause._tag !== 'Fail' ? 0 : 'NotFound' == exit.cause.error._tag ? 1000 : 60000) });
```
```ts
const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind !== 'ok' && result.kind !== 'failure' ? 0 : 'NotFound' == result.error.name ? 1000 : 60000) });
```

## Fallback reports (no edit)

```gherkin
@rule:migrate-cache @fix:none @phase3 @MG-11 @map:Exit.isFailure
Scenario: a TTL reading the cause or other Exit members
  Given a TTL callback that inspects `exit.cause`
  When the rule runs
  Then it reports `fallbackTtl` at the callback (3:15) and the text does not change
```
```ts
Cache.makeWith(load, {
  capacity: 1,
  timeToLive: (exit) => (Exit.isFailure(exit) && isTransient(exit.cause) ? Duration.seconds(1) : Duration.zero),
});
```

```gherkin
@rule:migrate-cache @fix:none @phase3 @MG-11 @map:Cache.makeWith
Scenario: a TTL that is a function identifier
  Given `timeToLive` is an identifier of a function defined elsewhere
  When the rule runs
  Then it reports `fallbackTtl` and the text does not change (the body cannot be inspected)
```
```ts
Cache.makeWith(load, { capacity: 1, timeToLive: ttlPolicy });
```

```gherkin
@rule:migrate-cache @fix:none @phase3 @MG-11 @map:Cache.refresh
Scenario: refresh and set have no counterpart
  Given one call of each
  When the rule runs
  Then each reports `fallbackCacheMember` and the text does not change
```
```ts
Cache.refresh(c, k);
Cache.set(c, k, v);
```

```gherkin
@rule:migrate-cache @fix:none @phase3 @MG-11 @T-1175 @SP-16 @map:Cache.makeWith
Scenario: a TTL that tests a cause tag other than Fail
  Given `timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause._tag === 'Die' ? 0 : 60000)`
  When the rule runs
  Then it reports `fallbackTtl` at the callback (3:15) and the text does not change
```
```ts
Cache.makeWith(load, {
  capacity: 1,
  timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause._tag === 'Die' ? 0 : 60000),
});
```

```gherkin
@rule:migrate-cache @fix:none @phase3 @MG-11 @T-1175 @SP-16 @map:Cache.makeWith
Scenario: a TTL that reads another member of the error
  Given `timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause.error.retryable ? 1000 : 60000)`
  When the rule runs
  Then it reports `fallbackTtl` at the callback (3:15) and the text does not change (only the error tag has a counterpart)
```
```ts
Cache.makeWith(load, {
  capacity: 1,
  timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause.error.retryable ? 1000 : 60000),
});
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-cache @fix:none @MG-11
Scenario: already migrated
  Given `memo(f, { key: (k) => k })`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
memo(f, { key: (k) => k });
```

```gherkin
@rule:migrate-cache @fix:none @MG-11 @T-1166
Scenario: a TTL already written over the result kind
  Given `memo(f, { key: (k) => k, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) })`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
memo(f, { key: (k) => k, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) });
```

```gherkin
@rule:migrate-cache @fix:none @MG-11
Scenario: a Cache object from another library
  Given `Cache` is imported from a package other than effect
  When the rule runs
  Then there is no report
```
```ts
import { Cache } from 'lru-cache-lib';
Cache.get(store, 'k');
```

```gherkin
@rule:migrate-cache @fix:none @MG-11
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-cache @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `Cache.get(cache, 'active')`
  When the rule runs with --fix in <host>
  Then the output is `cache('active')` byte for byte
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

```gherkin
@rule:migrate-cache @fix:none @MG-11 @T-1175 @SP-16
Scenario: a TTL already picking the failure by name
  Given `memo(f, { key: (k) => k, ttl: (result) => (result.kind === 'failure' && result.error.name === 'NotFound' ? 1000 : 60_000) })`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
memo(f, { key: (k) => k, ttl: (result) => (result.kind === 'failure' && result.error.name === 'NotFound' ? 1000 : 60_000) });
```

## Gap scenario from the e2e re-run #3 (T-887)

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @T-887 @map:Cache.makeWith @e2e:e2e-sample/test/sample.test.ts:63
Scenario: a construction effect read with yield star becomes the memoised function itself
  Given `const makeItemCache = Cache.makeWith(...)` and `const cache = yield* makeItemCache` in a generator of the same file
  When the rule runs with --fix
  Then it reports `autoMemo` for the construction (2:23) and for the read (4:17)
  And the read becomes `const cache = makeItemCache;`: the memoised function is not an op, so it is never read through `yield*` (or `use`), and later `cache('a')` is the op to run
```
```ts
const makeItemCache = Cache.makeWith((id: string) => load(id), { capacity: 16, timeToLive: (exit) => (exit._tag === 'Success' ? '1 minute' : '0 seconds') });
const program = Effect.gen(function* () {
  const cache = yield* makeItemCache;
  return cache;
});
```
```ts
const makeItemCache = memo((id: string) => load(id), { key: (id) => id, capacity: 16, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) });
const program = Effect.gen(function* () {
  const cache = makeItemCache;
  return cache;
});
```

## Cross-file memo hint (T-1188)

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @T-1188 @DL-56 @e2e:e2e-sample/test/sample.test.ts:62
Scenario: a listed construction from another module read with yield star becomes the memoised function itself
  Given the option `{ memoExports: ['makeItemCache'] }`, `makeItemCache` imported from another module, and `const cache = yield* makeItemCache` in a generator
  When the rule runs with --fix
  Then it reports `autoMemo` at the read (4:17)
  And the read becomes `const cache = makeItemCache;`, the same output as when the construction sits in this file; `yield* cache('a')` is left for migrate-gen
```
```ts
import { makeItemCache } from './lookup.ts';
const program = Effect.gen(function* () {
  const cache = yield* makeItemCache;
  return yield* cache('a');
});
```
```ts
import { makeItemCache } from './lookup.ts';
const program = Effect.gen(function* () {
  const cache = makeItemCache;
  return yield* cache('a');
});
```

```gherkin
@rule:migrate-cache @fix:auto @phase3 @MG-11 @T-1188 @DL-56 @e2e:e2e-sample/test/sample.test.ts:62
Scenario: a listed construction already read through use after migrate-gen becomes the memoised function itself
  Given the option `{ memoExports: ['makeItemCache'] }` and `const cache = await use(makeItemCache)` in an op body (migrate-gen rewrote the generator first)
  When the rule runs with --fix
  Then it reports `autoMemo` at the read (4:17)
  And the read becomes `const cache = makeItemCache;`; `await use(cache('a'))` is the op that runs and stays as written
```
```ts
import { makeItemCache } from './lookup.ts';
const program = op()(async ({ use }) => {
  const cache = await use(makeItemCache);
  return await use(cache('a'));
});
```
```ts
import { makeItemCache } from './lookup.ts';
const program = op()(async ({ use }) => {
  const cache = makeItemCache;
  return await use(cache('a'));
});
```

```gherkin
@rule:migrate-cache @fix:none @phase3 @MG-11 @T-1188 @DL-56
Scenario Outline: without the name in the list an imported read is left unchanged
  Given the option <options> and `const cache = yield* makeItemCache` where `makeItemCache` is imported from another module
  When the rule runs
  Then there is no report and the text does not change (the rule cannot see that the import is a cache)
  Examples:
    | options                              |
    | none                                 |
    | `{ memoExports: [] }`                |
    | `{ memoExports: ['otherCache'] }`    |
```
```ts
import { makeItemCache } from './lookup.ts';
const program = Effect.gen(function* () {
  const cache = yield* makeItemCache;
  return yield* cache('a');
});
```

```gherkin
@rule:migrate-cache @fix:none @phase3 @MG-11 @T-1188 @DL-56
Scenario: other uses of a listed name are left as written
  Given the option `{ memoExports: ['makeItemCache'] }`, the name passed on as an argument, read with `yield*` of a call `makeItemCache('a')`, and given to `use` together with a second argument
  When the rule runs
  Then there is no report and the text does not change (only a read of the bare name is the construction read)
```
```ts
import { makeItemCache } from './lookup.ts';
register(makeItemCache);
const program = Effect.gen(function* () {
  return yield* makeItemCache('a');
});
const other = op()(async ({ use }) => await use(makeItemCache, extra));
```

```gherkin
@rule:migrate-cache @fix:none @phase3 @DL-56 @T-1188
Scenario: the option shape is validated
  Given the rule options `{ memoExports: ['makeItemCache'] }`, `{ memoExports: [] }` and `{}`
  When the configuration is loaded
  Then the host accepts each of them, and also a configuration without options
  And it rejects `{ memoExports: 'makeItemCache' }`, `{ memoExports: [1] }` and an unknown key `{ memos: [] }`
```

# T-1317: a memo is never created inside an op body

Task T-1317 (found by the router upgrade T-852). Source of this section: `ai-plans/bdd/lint/migrate-cache-memo-hoist.feature.md`. The scenarios use `Cache`, `Duration`, `Effect`, `Exit` imported from effect, as the Background says.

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

# T-1335: a cache read over a lookup without parameters is a call without a key

Task T-1335 (found by the router upgrade T-852, run 2). Source of this section: `ai-plans/bdd/lint/migrate-cache-keyless-lookup.feature.md`. The scenarios use `Cache`, `Duration`, `Effect`, `Exit` imported from effect, as the Background says.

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
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Cache, Duration, Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

// T-1188: the cross-file scenarios import the construction from another module.
const IMPORT_MEMO = "import { makeItemCache } from './lookup.ts';";
const LISTED = [{ memoExports: ['makeItemCache'] }];
const importedRead = withHeader(
  lines(
    IMPORT_MEMO,
    'const program = Effect.gen(function* () {',
    '  const cache = yield* makeItemCache;',
    "  return yield* cache('a');",
    '});',
  ),
);

const valid: ValidCase[] = [
  {
    name: '[migrate-cache] already migrated',
    code: withHeader('memo(f, { key: (k) => k });'),
  },
  {
    name: '[migrate-cache] a TTL already written over the result kind',
    code: withHeader(
      "memo(f, { key: (k) => k, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) });",
    ),
  },
  {
    name: '[migrate-cache] a TTL already picking the failure by name',
    code: withHeader(
      "memo(f, { key: (k) => k, ttl: (result) => (result.kind === 'failure' && result.error.name === 'NotFound' ? 1000 : 60_000) });",
    ),
  },
  {
    name: '[migrate-cache] a Cache object from another library',
    code: lines("import { Cache } from 'lru-cache-lib';", "Cache.get(store, 'k');"),
  },
  ...[
    { label: 'no option', options: undefined },
    { label: 'an empty list', options: [{ memoExports: [] }] },
    { label: 'an unrelated list', options: [{ memoExports: ['otherCache'] }] },
  ].map(({ label, options }): ValidCase => ({
    name: `[migrate-cache] with ${label} an imported read is left unchanged`,
    code: importedRead,
    ...(options === undefined ? {} : { options }),
  })),
  {
    name: '[migrate-cache] other uses of a listed name are left as written',
    options: LISTED,
    code: withHeader(
      lines(
        IMPORT_MEMO,
        'register(makeItemCache);',
        'const program = Effect.gen(function* () {',
        "  return yield* makeItemCache('a');",
        '});',
        'const other = op()(async ({ use }) => await use(makeItemCache, extra));',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] the hoisted form is clean',
    code: withHeader(
      lines(
        'const cache = memo((k) => load(k), { key: (k) => k });',
        "const program = op()(async ({ use }) => await use(cache('a')));",
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] an await use of a call that is not a cache construction is left alone',
    code: withHeader(
      lines(
        'const program = op()(async ({ use }) => {',
        "  const one = await use(fetchOne('a'));",
        '  return one;',
        '});',
      ),
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-cache] makeWith with a success-only TTL',
    code: withHeader(
      lines(
        'function* build() {',
        '  const cache = yield* Cache.makeWith((id: string) => lookup(id), {',
        '    capacity: 1,',
        '    timeToLive: (exit) => (Exit.isSuccess(exit) && exit.value ? Duration.millis(ms) : Duration.zero),',
        '  });',
        '  return cache;',
        '}',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'function* build() {',
        '  const cache = memo((id: string) => lookup(id), {',
        '    key: (id) => id,',
        '    capacity: 1,',
        "    ttl: (result) => (result.kind === 'ok' && result.value ? ms : 0),",
        '  });',
        '  return cache;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-cache] makeWith with a lookup that takes no arguments',
    code: withHeader(
      lines(
        'function* build() {',
        '  const cache = yield* Cache.makeWith(() => queryActive(config), {',
        '    capacity: 1,',
        '    timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.millis(config.cacheMs) : Duration.zero),',
        '  });',
        '  return cache;',
        '}',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'function* build() {',
        '  const cache = memo(() => queryActive(config), {',
        '    capacity: 1,',
        "    ttl: (result) => (result.kind === 'ok' ? config.cacheMs : 0),",
        '  });',
        '  return cache;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-cache] make with a constant TTL',
    code: withHeader("const c = Cache.make({ lookup, capacity: 10, timeToLive: '1 minute' });"),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof lookup>[0]) => lookup(k), { key: (k) => k, capacity: 10, ttl: 60_000 });',
    ),
  },
  {
    name: '[migrate-cache] make with a Duration constructor TTL and without capacity',
    code: withHeader('const c = Cache.make({ lookup, timeToLive: Duration.seconds(30) });'),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof lookup>[0]) => lookup(k), { key: (k) => k, ttl: 30_000 });',
    ),
  },
  {
    name: '[migrate-cache] a lookup that is a function reference and a TTL function with a constant body',
    code: withHeader(
      'Cache.makeWith(queryActive, { capacity: 1, timeToLive: () => Duration.minutes(1) });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'memo((k: Parameters<typeof queryActive>[0]) => queryActive(k), { key: (k) => k, capacity: 1, ttl: () => 60_000 });',
    ),
  },
  {
    name: '[migrate-cache] a TTL given as a constant that migrate-time already made a number',
    code: withHeader(
      lines(
        'const TTL_MS = 5_000;',
        'const c = Cache.makeWith((id: string) => load(id), { capacity: 2, timeToLive: TTL_MS });',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'const TTL_MS = 5_000;',
        'const c = memo((id: string) => load(id), { key: (id) => id, capacity: 2, ttl: TTL_MS });',
      ),
    ),
  },
  {
    name: '[migrate-cache] Cache.get becomes a call of the memoised function',
    code: withHeader("Cache.get(cache, 'active');"),
    errors: [report('autoCacheGet')],
    output: withHeader("cache('active');"),
  },
  {
    name: '[migrate-cache] Cache.get with a computed key expression',
    code: withHeader('Cache.get(cache, config.signatureSecretArn);'),
    errors: [report('autoCacheGet')],
    output: withHeader('cache(config.signatureSecretArn);'),
  },
  {
    name: '[migrate-cache] Cache.get as the operand of yield star in a generator',
    code: withHeader(
      lines('function* read(k: string) {', '  return yield* Cache.get(cache, k);', '}'),
    ),
    errors: [report('autoCacheGet')],
    output: withHeader(lines('function* read(k: string) {', '  return yield* cache(k);', '}')),
  },
  {
    name: '[migrate-cache] invalidate and invalidateAll become members of the memoised function',
    code: withHeader(lines('Cache.invalidate(c, k);', 'Cache.invalidateAll(c);')),
    errors: [report('autoCacheMember'), report('autoCacheMember')],
    output: withHeader(lines('c.invalidate(k);', 'c.clear();')),
  },
  {
    name: '[migrate-cache] makeWith with a TTL that reads the exit tag and returns duration strings',
    code: withHeader(
      "const cache = Cache.makeWith((id: string) => load(id), { capacity: 16, timeToLive: (exit) => (exit._tag === 'Success' ? '1 minute' : '0 seconds'), requireServicesAt: 'lookup' });",
    ),
    errors: [reportAt('autoMemo', 2, 15)],
    output: withHeader(
      "const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 16, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) });",
    ),
  },
  {
    name: '[migrate-cache] makeWith with a TTL that tests the Failure tag',
    code: withHeader(
      "const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (exit._tag === 'Failure' ? Duration.seconds(5) : Duration.minutes(1)) });",
    ),
    errors: [reportAt('autoMemo', 2, 15)],
    output: withHeader(
      "const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind !== 'ok' ? 5_000 : 60_000) });",
    ),
  },
  {
    name: '[migrate-cache] makeWith with a TTL that negates the success test',
    code: withHeader(
      'const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (!Exit.isSuccess(exit) ? Duration.seconds(5) : Duration.minutes(1)) });',
    ),
    errors: [reportAt('autoMemo', 2, 15)],
    output: withHeader(
      "const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind !== 'ok' ? 5_000 : 60_000) });",
    ),
  },
  {
    name: '[migrate-cache] makeWith with a TTL that uses the loose not-equal on the Failure tag',
    code: withHeader(
      "const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (exit._tag != 'Failure' ? Duration.minutes(1) : Duration.zero) });",
    ),
    errors: [reportAt('autoMemo', 2, 15)],
    output: withHeader(
      "const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) });",
    ),
  },
  {
    name: '[migrate-cache] makeWith with a TTL that picks a failure by the tag of its error',
    code: withHeader(
      "const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause._tag === 'Fail' && exit.cause.error._tag === 'NotFound' ? Duration.seconds(5) : Duration.minutes(1)) });",
    ),
    errors: [reportAt('autoMemo', 2, 15)],
    output: withHeader(
      "const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind !== 'ok' && result.kind === 'failure' && result.error.name === 'NotFound' ? 5_000 : 60_000) });",
    ),
  },
  {
    name: '[migrate-cache] makeWith with a TTL that compares the error tag loosely and with the literal first',
    code: withHeader(
      "const cache = Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause._tag !== 'Fail' ? 0 : 'NotFound' == exit.cause.error._tag ? 1000 : 60000) });",
    ),
    errors: [reportAt('autoMemo', 2, 15)],
    output: withHeader(
      "const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: (result) => (result.kind !== 'ok' && result.kind !== 'failure' ? 0 : 'NotFound' == result.error.name ? 1000 : 60000) });",
    ),
  },
  {
    name: '[migrate-cache] a TTL reading the cause or other Exit members',
    code: withHeader(
      lines(
        'Cache.makeWith(load, {',
        '  capacity: 1,',
        '  timeToLive: (exit) => (Exit.isFailure(exit) && isTransient(exit.cause) ? Duration.seconds(1) : Duration.zero),',
        '});',
      ),
    ),
    errors: [reportAt('fallbackTtl', 4, 15)],
    output: null,
  },
  {
    name: '[migrate-cache] a TTL that tests a cause tag other than Fail',
    code: withHeader(
      lines(
        'Cache.makeWith(load, {',
        '  capacity: 1,',
        "  timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause._tag === 'Die' ? 0 : 60000),",
        '});',
      ),
    ),
    errors: [reportAt('fallbackTtl', 4, 15)],
    output: null,
  },
  {
    name: '[migrate-cache] a TTL that reads another member of the error',
    code: withHeader(
      lines(
        'Cache.makeWith(load, {',
        '  capacity: 1,',
        "  timeToLive: (exit) => (exit._tag === 'Failure' && exit.cause.error.retryable ? 1000 : 60000),",
        '});',
      ),
    ),
    errors: [reportAt('fallbackTtl', 4, 15)],
    output: null,
  },
  {
    name: '[migrate-cache] a TTL that is a function identifier',
    code: withHeader('Cache.makeWith(load, { capacity: 1, timeToLive: ttlPolicy });'),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache][T-1335] a read of a key-less lookup is a call without arguments',
    code: withHeader(
      lines(
        'const cache = Cache.makeWith(() => queryRows(), { capacity: 1 });',
        "const rows = Cache.get(cache, 'active');",
      ),
    ),
    errors: [reportAt('autoMemo', 2, 15), reportAt('autoCacheGet', 3, 14)],
    output: withHeader(
      lines('const cache = memo(() => queryRows(), { capacity: 1 });', 'const rows = cache();'),
    ),
  },
  {
    name: '[migrate-cache][T-1335] a make with a key-less lookup property: get and invalidate drop the constant key',
    code: withHeader(
      lines(
        'function* build() {',
        '  const cache = yield* Cache.make({ lookup: () => queryRows(), capacity: 1 });',
        "  Cache.invalidate(cache, 'active');",
        "  return yield* Cache.get(cache, 'active');",
        '}',
      ),
    ),
    errors: [
      reportAt('autoMemo', 3, 24),
      reportAt('autoCacheMember', 4, 3),
      reportAt('autoCacheGet', 5, 17),
    ],
    output: withHeader(
      lines(
        'function* build() {',
        '  const cache = memo(() => queryRows(), { capacity: 1 });',
        '  cache.invalidate();',
        '  return yield* cache();',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1335] an identifier or member key is dropped on a key-less lookup',
    code: withHeader(
      lines(
        'const cache = Cache.makeWith(() => queryRows(), { capacity: 1 });',
        'Cache.get(cache, id);',
        'Cache.get(cache, cfg.name);',
      ),
    ),
    errors: [
      reportAt('autoMemo', 2, 15),
      reportAt('autoCacheGet', 3, 1),
      reportAt('autoCacheGet', 4, 1),
    ],
    output: withHeader(
      lines('const cache = memo(() => queryRows(), { capacity: 1 });', 'cache();', 'cache();'),
    ),
  },
  {
    name: '[migrate-cache][T-1335] a lookup with a parameter, a function reference or an unknown cache keeps the key',
    code: withHeader(
      lines(
        'const byId = Cache.makeWith((id: string) => load(id), { capacity: 4 });',
        'const byRef = Cache.make({ lookup: load, capacity: 4 });',
        "Cache.get(byId, 'a');",
        "Cache.get(byRef, 'b');",
        "Cache.get(other, 'c');",
      ),
    ),
    errors: [
      reportAt('autoMemo', 2, 14),
      reportAt('autoMemo', 3, 15),
      reportAt('autoCacheGet', 4, 1),
      reportAt('autoCacheGet', 5, 1),
      reportAt('autoCacheGet', 6, 1),
    ],
    output: withHeader(
      lines(
        'const byId = memo((id: string) => load(id), { key: (id) => id, capacity: 4 });',
        'const byRef = memo((k: Parameters<typeof load>[0]) => load(k), { key: (k) => k, capacity: 4 });',
        "byId('a');",
        "byRef('b');",
        "other('c');",
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1335] a call as the key of a key-less lookup is reported and left (exceptional)',
    code: withHeader(
      lines(
        'const cache = Cache.makeWith(() => queryRows(), { capacity: 1 });',
        'Cache.get(cache, nextKey());',
      ),
    ),
    errors: [reportAt('autoMemo', 2, 15), reportAt('fallbackCacheMember', 3, 1)],
    output: withHeader(
      lines(
        'const cache = memo(() => queryRows(), { capacity: 1 });',
        'Cache.get(cache, nextKey());',
      ),
    ),
    followUp: true,
  },
  {
    name: '[migrate-cache] refresh and set have no counterpart',
    code: withHeader(lines('Cache.refresh(c, k);', 'Cache.set(c, k, v);')),
    errors: [report('fallbackCacheMember'), report('fallbackCacheMember')],
    output: null,
  },
  {
    name: '[migrate-cache] a construction effect read with yield star becomes the memoised function itself',
    code: withHeader(
      lines(
        "const makeItemCache = Cache.makeWith((id: string) => load(id), { capacity: 16, timeToLive: (exit) => (exit._tag === 'Success' ? '1 minute' : '0 seconds') });",
        'const program = Effect.gen(function* () {',
        '  const cache = yield* makeItemCache;',
        '  return cache;',
        '});',
      ),
    ),
    errors: [reportAt('autoMemo', 2, 23), reportAt('autoMemo', 4, 17)],
    output: withHeader(
      lines(
        "const makeItemCache = memo((id: string) => load(id), { key: (id) => id, capacity: 16, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) });",
        'const program = Effect.gen(function* () {',
        '  const cache = makeItemCache;',
        '  return cache;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache] a listed construction from another module read with yield star becomes the memoised function itself',
    options: LISTED,
    code: importedRead,
    errors: [reportAt('autoMemo', 4, 17)],
    output: withHeader(
      lines(
        IMPORT_MEMO,
        'const program = Effect.gen(function* () {',
        '  const cache = makeItemCache;',
        "  return yield* cache('a');",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache] a listed construction already read through use after migrate-gen becomes the memoised function itself',
    options: LISTED,
    code: withHeader(
      lines(
        IMPORT_MEMO,
        'const program = op()(async ({ use }) => {',
        '  const cache = await use(makeItemCache);',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
    errors: [reportAt('autoMemo', 4, 17)],
    output: withHeader(
      lines(
        IMPORT_MEMO,
        'const program = op()(async ({ use }) => {',
        '  const cache = makeItemCache;',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] a cache that reads only module names moves to module level',
    code: withHeader(
      lines(
        'const load = (id: string) => fetchOne(id);',
        'const program = op()(async ({ use }) => {',
        '  const cache = await use(Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: Duration.minutes(1) }));',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
    errors: [reportAt('autoMemoHoist', 4, 27)],
    output: withHeader(
      lines(
        'const load = (id: string) => fetchOne(id);',
        'const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: 60_000 });',
        'const program = op()(async ({ use }) => {',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] the memo of an op inside an exported object goes before the whole statement with that indent',
    code: withHeader(
      lines(
        'export const wiring = {',
        '  items: () =>',
        '    op()(async ({ use }) => {',
        '      const cache = await use(Cache.make({',
        '        lookup: load,',
        '        capacity: 8,',
        '      }));',
        "      return await use(cache('a'));",
        '    }),',
        '};',
      ),
    ),
    errors: [reportAt('autoMemoHoist', 5, 31)],
    output: withHeader(
      lines(
        'const cache = memo((k: Parameters<typeof load>[0]) => load(k), {',
        '  key: (k) => k,',
        '  capacity: 8,',
        '});',
        'export const wiring = {',
        '  items: () =>',
        '    op()(async ({ use }) => {',
        "      return await use(cache('a'));",
        '    }),',
        '};',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] a lookup that reads a local of the op stays in the op without the wrapper',
    code: withHeader(
      lines(
        'const program = op()(async ({ use, deps }) => {',
        '  const store = deps.store;',
        '  const cache = await use(Cache.makeWith((id: string) => store.read(id), { capacity: 1 }));',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
    errors: [reportAt('autoMemo', 4, 27)],
    output: withHeader(
      lines(
        'const program = op()(async ({ use, deps }) => {',
        '  const store = deps.store;',
        '  const cache = memo((id: string) => store.read(id), { key: (id) => id, capacity: 1 });',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] a lookup that reads the deps parameter itself stays in the op',
    code: withHeader(
      lines(
        'const program = op()(async ({ use, deps }) => {',
        '  const cache = await use(Cache.makeWith((id: string) => deps.store.read(id), { capacity: 1 }));',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
    errors: [reportAt('autoMemo', 3, 27)],
    output: withHeader(
      lines(
        'const program = op()(async ({ use, deps }) => {',
        '  const cache = memo((id: string) => deps.store.read(id), { key: (id) => id, capacity: 1 });',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] a name taken at module level or a let declaration is not moved',
    code: withHeader(
      lines(
        'const cache = new Map<string, string>();',
        'const first = op()(async ({ use }) => {',
        '  const cache = await use(Cache.make({ lookup: load, capacity: 2 }));',
        "  return await use(cache('a'));",
        '});',
        'const second = op()(async ({ use }) => {',
        '  let table = await use(Cache.make({ lookup: load, capacity: 2 }));',
        "  return await use(table('a'));",
        '});',
      ),
    ),
    errors: [reportAt('autoMemo', 4, 27), reportAt('autoMemo', 8, 25)],
    output: withHeader(
      lines(
        'const cache = new Map<string, string>();',
        'const first = op()(async ({ use }) => {',
        '  const cache = memo((k: Parameters<typeof load>[0]) => load(k), { key: (k) => k, capacity: 2 });',
        "  return await use(cache('a'));",
        '});',
        'const second = op()(async ({ use }) => {',
        '  let table = memo((k: Parameters<typeof load>[0]) => load(k), { key: (k) => k, capacity: 2 });',
        "  return await use(table('a'));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] a cache used as an expression inside an op loses the wrapper',
    code: withHeader(
      lines(
        'const program = op()(async ({ use }) => {',
        '  return await use(Cache.make({ lookup: load }));',
        '});',
      ),
    ),
    errors: [reportAt('autoMemo', 3, 20)],
    output: withHeader(
      lines(
        'const program = op()(async ({ use }) => {',
        '  return memo((k: Parameters<typeof load>[0]) => load(k), { key: (k) => k });',
        '});',
      ),
    ),
  },
];

runRuleCases(
  'migrate-cache',
  migrateCacheRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('migrate-cache options', () => {
  const NAME = 'migrate-cache';
  it('[T-1188] accepts no option, an empty object and a list of export names', () => {
    expect(acceptsOptions(NAME, migrateCacheRule, [])).toBe(true);
    expect(acceptsOptions(NAME, migrateCacheRule, [{}])).toBe(true);
    expect(acceptsOptions(NAME, migrateCacheRule, [{ memoExports: [] }])).toBe(true);
    expect(acceptsOptions(NAME, migrateCacheRule, LISTED)).toBe(true);
  });
  it('[T-1188] rejects a string, a non-string entry and an unknown key', () => {
    expect(acceptsOptions(NAME, migrateCacheRule, [{ memoExports: 'makeItemCache' }])).toBe(false);
    expect(acceptsOptions(NAME, migrateCacheRule, [{ memoExports: [1] }])).toBe(false);
    expect(acceptsOptions(NAME, migrateCacheRule, [{ memos: [] }])).toBe(false);
  });
});
