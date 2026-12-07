# T-1398: migrate-cache drops a ManagedRuntime runner that only yields the cache; migrate-services leaves such a run to it

Task T-1398 (GAP, found by T-1394). `rt.runPromise(Cache.make(...))` / `rt.runSync(Cache.make(...))` on a `ManagedRuntime` ended as `run(op(...)(... provide(memo(...), ...)))`, which does not type-check. The scenarios are also in the headers of `packages/lint/test/rules/migrate-cache-runtime-runner.spec.ts` (rules `migrate-cache` and `migrate-services`).

Why dropping the runner keeps the meaning: building a cache only allocates it, so the runtime yields the cache and nothing else. `memo(lookup)` takes no dependencies at construction: its lookup runs when a read `cache(key)` is run, and that run supplies the lookup's dependencies. The runtime's layers reach the lookup through the read (`rt.runPromise(Cache.get(c, k))` becomes a run that provides `rt.deps` to `c(k)`), never through the construction. The only runtime that can be dropped is one the file declares as `ManagedRuntime.make(...)`: any other receiver of a runner method is not known to be a runtime, so the construction is reported.

```gherkin
Feature: a runtime run around a cache construction is dropped or reported

  Background:
    Given a file that imports `Cache`, `Effect`, `Layer` and `ManagedRuntime` from 'effect'
    And `const rt = ManagedRuntime.make(layer)` at module level

  # valid
  Scenario: a runtime run that only yields the cache is dropped
    Given `rt.runSync(Cache.make(...))`, `rt.runSync(Cache.makeWith(...))`, or `await rt.runPromise(Cache.make(...))` in a plain async function
    When migrate-cache runs with --fix
    Then it reports `autoMemo` and writes `memo(...)` in place of the whole runner call (and of its `await`)

  # valid
  Scenario: a lookup that reads a service is dropped the same way
    Given `rt.runSync(Cache.make({ lookup: (k) => Effect.flatMap(Db, (db) => db.get(k)), capacity: 10 }))`
    When migrate-cache runs with --fix
    Then the lookup text is kept in the memo, because the read supplies its dependencies

  # valid
  Scenario: a runtime run in an op body is dropped in place, not hoisted
    Given `const cache = await rt.runPromise(Cache.make(...))` in an op body
    When migrate-cache runs with --fix
    Then the op body holds `const cache = memo(...)`, so every call still builds its own cache

  # valid
  Scenario: every spelling of the runtime declaration is recognised
    Given the runtime declared with `ManagedRuntime` imported as `MR`, or as a namespace import of 'effect/ManagedRuntime'
    When migrate-cache runs with --fix
    Then `MR.make(layer)` counts as a runtime and the run is dropped

  # valid
  Scenario: a read of the dropped runner's result becomes a memo call
    Given `const cache = rt.runSync(Cache.make(...))` and `Cache.get(cache, 'a')`
    When migrate-cache runs with --fix
    Then the construction becomes `memo(...)` and the read becomes `cache('a')`

  # invalid
  Scenario: a runtime run whose result is not the cache is a fallback
    Given `rt.runSyncExit(...)`, an awaited `rt.runPromiseExit(...)`, `rt.runFork(...)`, `rt.runCallback(...)`, a `rt.runPromise(...)` that is not awaited, `rt.runPromise(..., { signal })`, or a destructured `rt.runSync(...)`
    When migrate-cache runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # invalid
  Scenario: a runner method of an object that is not known to be a runtime is a fallback
    Given `rt.runSync(Cache.make(...))` where `rt` is a parameter, a `declare const`, an import, a property (`app.runtime`), the result of a call, or a name the file declares twice, or a variable whose initialiser is not `ManagedRuntime.make(...)`
    When migrate-cache runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # exceptional
  Scenario: a construction that cannot become memo keeps its own fallback inside a runtime run
    Given `rt.runSync(Cache.make(...))` whose time to live cannot be read, or whose lookup is a call
    When migrate-cache runs with --fix
    Then it reports only `fallbackTtl` on the value, or only `fallbackCacheShape`, once, and changes nothing

  # invalid
  Scenario: migrate-services does not wrap a runtime run whose operand is a construction
    Given `const rt = ManagedRuntime.make(layer)` and `await rt.runPromise(Cache.make(...))` (or `Cache.makeWith`, or `Cache` imported as `C`)
    When migrate-services runs with --fix
    Then it reports `fallbackLayer` on the `ManagedRuntime.make` call and changes nothing, so migrate-cache owns the construction

  # valid
  Scenario: migrate-services still wraps any other runtime run
    Given `const rt = ManagedRuntime.make(layer)` and `rt.runPromise(handler(ids))`
    When migrate-services runs with --fix
    Then it reports `autoManagedRuntime` and writes the run over `rt.deps`
```

Unit tests are generated from this BDD description.
