# T-1398: the codemod drops a ManagedRuntime run around a cache construction and the output type-checks

Task T-1398 (GAP, found by T-1394). The scenarios are also in the header of `packages/cli/test/codemod-cache-runtime-runner.spec.ts`.

Why: `rt.runPromise(Cache.make(...))` / `rt.runSync(Cache.make(...))` came out as `run(op(...)(... provide(memo(...), ...)))`, which does not type-check. A construction only allocates the cache, and `memo` takes its lookup's dependencies at the read, so the runtime's layers reach the lookup through the read (`provide(c('a'), await use(rt.deps))`). The end result of the full multi-pass codemod must be valid code.

```gherkin
Feature: the codemod turns a runtime cache construction into memo and the output type-checks

  Background:
    Given a real project in a temp directory with a strict tsconfig and the workspace packages linked
    And the real plugin and real ports
    And a service `Db`, a layer for it and `const rt = ManagedRuntime.make(layer)`
    And "type-checks" means `tsc --noEmit -p tsconfig.json` prints nothing and exits 0

  # valid
  Scenario: a module-level rt.runSync over Cache.make with a lookup that reads Db becomes memo and type-checks
    Given a file with `export const c = rt.runSync(Cache.make(...))` whose lookup is an `Effect.gen` reading `Db`, read by `rt.runPromise(Cache.get(c, 'a'))`
    When the codemod runs
    Then the output has `export const c = memo(` and no `rt.runSync`, no `run(memo(` and no `provide(memo(`
    And the read provides the runtime deps: `provide(c('a'), await use(rt.deps))`
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: an awaited rt.runPromise over Cache.make in an async function becomes memo and type-checks
    Given an async function with `const c = await rt.runPromise(Cache.make(...))` that returns `rt.runPromise(Cache.get(c, 'a'))`
    When the codemod runs
    Then the output has `const c = memo(` and no `run(memo(` and no `provide(memo(`
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: rt.runSync over Cache.makeWith becomes memo and type-checks
    Given `export const c = rt.runSync(Cache.makeWith(...))` read by `rt.runPromise(Cache.get(c, 'a'))`
    When the codemod runs
    Then the output has `export const c = memo(`, type-checks, and a second run changes nothing

  # invalid
  Scenario: Exit runs, a promise that is not awaited and a runner with options are left for the user
    Given `rt.runPromiseExit(Cache.make(...))`, `export const pending = rt.runPromise(Cache.make(...))` and an awaited `rt.runPromise(Cache.make(...), { signal })`
    When the codemod runs
    Then each construction is left as written and no `memo(` is written
    And the residual lists a `migrate-cache` `fallbackCacheShape` site for each
    And the run reports no write errors and a second run changes nothing

  # exceptional
  Scenario: a runner of a runtime the file does not declare is left for the user
    Given `declare const rt: ManagedRuntime.ManagedRuntime<Db, never>` and `rt.runSync(Cache.make(...))`
    When the codemod runs
    Then the construction is left as written, the residual lists a `migrate-cache` `fallbackCacheShape` site, no `memo(` is written, and a second run changes nothing
```

Unit tests are generated from this BDD description.
