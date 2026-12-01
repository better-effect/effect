# T-1414: a flatMap over a cache construction that `provide` runs becomes the effect of the memo

Task T-1414 (GAP, leftovers of T-1400). The scenarios are also in the header of `packages/lint/test/rules/migrate-cache-provided-flatmap.spec.ts` (migrate-cache).

Why: after migrate-services wraps `rt.runPromise(Effect.flatMap(Cache.make(...), f))` as `use(provide(Effect.flatMap(...), await use(rt.deps)))`, migrate-cache no longer saw a runner or a `use` around the flatMap, so it reported `fallbackCacheShape` and left `Effect.flatMap` and `Cache.make` in the wrapper. `provide` takes an op and runs it where it stands, exactly like `use`, so `f(memo)` is what it expects, and a new memo per run is what the Effect form built.

```gherkin
Feature: migrate-cache rewrites a flatMap over a construction that is the op of a core `provide`

  Background:
    Given a file that imports `Cache`, `Effect` from 'effect' and `op`, `provide` from '@better-effect/core'

  # valid
  Scenario: the flatMap becomes the callback applied to the memo
    Given `use(provide(Effect.flatMap(Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10 }), (cache) => cache('a')), deps))`
    When migrate-cache runs with --fix
    Then it reports `autoMemo` and writes `use(provide(((cache) => cache('a'))(memo(...)), deps))`

  # valid
  Scenario: the same holds for Cache.makeWith with a reference lookup
    Given `Effect.flatMap(Cache.makeWith(fetchItem, { capacity: 10 }), (cache) => cache('a'))` as the op of `provide`
    When migrate-cache runs with --fix
    Then the memo has the typed key parameter and replaces the construction

  # invalid
  Scenario: a flatMap that is not the op of a core provide stays a fallback
    Given the flatMap as the deps argument of `provide`, and inside a plain call
    When migrate-cache runs with --fix
    Then it reports `fallbackCacheShape` and changes nothing

  # exceptional
  Scenario: Effect.map over a construction inside provide stays a fallback
    Given `provide(Effect.map(Cache.make(...), f), deps)`
    When migrate-cache runs with --fix
    Then it reports `fallbackCacheShape` and changes nothing: a mapped value is not an op
```
