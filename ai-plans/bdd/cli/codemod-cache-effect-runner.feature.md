# T-1394: the codemod drops an Effect runner around a cache construction and the output type-checks

Task T-1394 (GAP, found by T-1386). The scenarios are also in the header of `packages/cli/test/codemod-cache-effect-runner.spec.ts`.

Why: migrate-cache fixes before migrate-run, so a construction inside `Effect.runSync` / `await Effect.runPromise` came out as `Effect.runSync(memo(...))` or `unwrap(await run(memo(...), {}))`, which does not type-check. The end result of the full multi-pass codemod must be valid code.

```gherkin
Feature: the codemod turns a run cache construction into memo and the output type-checks

  Background:
    Given a real project in a temp directory with a strict tsconfig and the workspace packages linked
    And the real plugin and real ports
    And "type-checks" means `tsc --noEmit -p tsconfig.json` prints nothing and exits 0

  # valid
  Scenario: a module-level Effect.runSync over Cache.make becomes memo and type-checks
    Given a file with `export const cache = Effect.runSync(Cache.make(...))` read by `Effect.runPromise(Cache.get(cache, 'a'))`
    When the codemod runs
    Then the output has `export const cache = memo(` and no `Effect.runSync` and no `run(memo(`
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: an awaited Effect.runPromise over Cache.makeWith in an async function becomes memo and type-checks
    Given an async handler with `const cache = await Effect.runPromise(Cache.makeWith(...))` that returns
      `Effect.runPromise(Cache.get(cache, key))`
    When the codemod runs
    Then the output has `const cache = memo(` and no `run(memo(`
    And the output type-checks
    And a second run changes nothing

  # invalid
  Scenario: Exit runners and a promise that is not awaited are left for the user
    Given a file with `Effect.runSyncExit(Cache.make(...))`, an awaited `Effect.runPromiseExit(Cache.make(...))` and
      `export const pending = Effect.runPromise(Cache.make(...))`
    When the codemod runs
    Then each construction is left as written and no `memo(` is written
    And the residual lists a `migrate-cache` `fallbackCacheShape` site for each
    And a second run changes nothing

  # exceptional
  Scenario: a runner with options is left for the user and the run does not throw
    Given an async function with `await Effect.runPromise(Cache.make(...), { signal })`
    When the codemod runs
    Then the construction is left as written, the residual lists a `migrate-cache` `fallbackCacheShape` site,
      and the run reports no write errors
```
