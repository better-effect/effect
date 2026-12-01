# T-1414: the run wrapper of `rt.runPromise(Effect.flatMap(Cache.make(...), f))` states the lookup failures

Task T-1414 (GAP, leftovers of T-1400). The scenarios are also in the header of `packages/lint/test/rules/migrate-services-cache-flatmap-errors.spec.ts` (migrate-services).

Why: the wrapper migrate-services writes around a runtime run of a flatMap over a cache construction carried no spec, so once migrate-cache turns the construction into a memo, tsc reports `use: error not declared` as soon as the lookup can fail. The construction cannot fail, so the run fails with what the lookup fails with, which the same readers as the generator case (T-1400) can name from the lookup.

```gherkin
Feature: the wrapper of a runtime run over a flatMap of a cache construction lists the lookup failures

  Background:
    Given a file with `const rt = ManagedRuntime.make(layer)` and the import of `Cache`, `Effect`, `Layer`, `ManagedRuntime` from 'effect'

  # valid
  Scenario: a flatMap over a construction that reads the cache gives the wrapper an errors entry
    Given `rt.runPromise(Effect.flatMap(Cache.make({ lookup: (k) => fetchItem(k), capacity: 10 }), (cache) => Cache.get(cache, 'a')))`
    And the same awaited in an async function, and with `Cache.makeWith(fetchItem, { capacity: 10 })`
    When migrate-services runs with --fix
    Then the wrapper is `op<{ errors: ErrorOf<ReturnType<typeof fetchItem>> }>('sample_L<line>')(...)` around `provide(<the flatMap>, await use(rt.deps))`

  # invalid
  Scenario: a flatMap whose lookup or callback cannot be read keeps a wrapper without a spec
    Given a lookup with a block body, a lookup that reads a parameter of its own, a callback that does more than `Cache.get(cache, key)`
    When migrate-services runs with --fix
    Then the wrapper is written as before, with no spec

  # exceptional
  Scenario: a flatMap over an ordinary op is not a cache read
    Given `rt.runPromise(Effect.flatMap(load(1), (x) => g(x)))`
    When migrate-services runs with --fix
    Then the wrapper is written as before, with no spec
```
