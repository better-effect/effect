# T-1414: the codemod finishes the cache lookup leftovers of T-1400 and the output type-checks

Task T-1414 (GAP, leftovers of T-1400). The scenarios are also in the header of `packages/cli/test/codemod-cache-lookup-leftovers.spec.ts` (cli codemod).

Why: four shapes still ended with a tsc error after the full codemod. A body-local `const c = yield* Cache.make(...)` read as `await use(c('a'))` in an op with no `errors` entry; `rt.runPromise(Effect.flatMap(Cache.make(...), f))` kept `Effect.flatMap` and `Cache.make` inside the wrapper; `Cache.makeWith(fetchItem, ...)` and `lookup: fetchItem` gave `memo((k) => fetchItem(k), ...)` with an implicit `unknown` parameter; `rt.runPromise(handler(ids))` carries no spec. "Type-checks" means `tsc --noEmit -p tsconfig.json` prints nothing and exits 0.

```gherkin
Feature: the leftovers of the fallible cache lookup are migrated or stay visibly open

  Background:
    Given a real project in a temp directory with a strict tsconfig and the workspace packages linked
    And the real plugin and real ports
    And `fetchItem` returns an Effect that can fail with `Error`

  # valid
  Scenario: a generator reading a body-local cache declares the lookup failure
    Given `const c = yield* Cache.make(...)` and `const d = yield* Effect.map(Cache.make(...), f)` in generators that read them with `yield* Cache.get(...)`
    When the codemod runs
    Then the caches are hoisted to module level and each op is `op<{ errors: ErrorOf<ReturnType<typeof <name>>>; deps: ... }>('<op>')`
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: a runtime run of a flatMap over a construction becomes a wrapper around the memo
    Given `const rt = ManagedRuntime.make(layer)`, `rt.runPromise(Effect.flatMap(Cache.make(...), (cache) => Cache.get(cache, 'a')))` and the awaited form with `Cache.makeWith(fetchItem, ...)`
    When the codemod runs
    Then no `Effect.flatMap`, `Cache.make` or `rt.runPromise` is left
    And each wrapper is `op<{ errors: ErrorOf<ReturnType<typeof fetchItem>> }>('...')` around `provide(((cache) => cache('a'))(memo(...)), await use(rt.deps))`
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: a lookup that is a function reference gets a typed key parameter
    Given module caches built with `Cache.makeWith(fetchItem, ...)`, `lookup: fetchItem` and `lookup: api.fetchItem`, read by a generator
    When the codemod runs
    Then the memos are `memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), ...)` (resp. `api.fetchItem`)
    And the output type-checks
    And a second run changes nothing

  # invalid
  Scenario: a reference the key type cannot be read from stays a visible fallback
    Given `Cache.make({ lookup: loads['a'], capacity: 4 })` with a computed member lookup
    When the codemod runs
    Then the construction is left as written and the residual lists `migrate-cache` `fallbackCacheShape`
    And a second run changes nothing

  # exceptional
  Scenario: other services wrappers still carry no spec
    Given `rt.runPromise(handler(ids))` where `handler` fails with `Error`
    When the codemod runs
    Then the wrapper is `op('...')` with no `errors` entry
    And tsc still reports `use: error not declared` for it (the documented follow-up, not hidden)
    And a second run changes nothing
```
