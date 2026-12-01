# T-1399: the codemod applies Effect.map / Effect.flatMap over a cache construction to the memo and the output type-checks

Task T-1399 (GAP, found by T-1394). The scenarios are also in the header of `packages/cli/test/codemod-cache-effect-map.spec.ts`.

Why: migrate-cache wrote `memo(...)` inside `Effect.map` / `Effect.flatMap`, and migrate-combinators then wrote `map(memo(...), f)` or an op that `use`s the memo, which does not type-check. `pipe(Cache.make(...), Effect.runSync)` left `import { pipe } from 'effect'`. The end result of the full multi-pass codemod must be valid code.

```gherkin
Feature: the codemod applies Effect.map / Effect.flatMap over a cache construction to the memo and the output type-checks

  Background:
    Given a real project in a temp directory with a strict tsconfig and the workspace packages linked
    And the real plugin and real ports
    And "type-checks" means `tsc --noEmit -p tsconfig.json` prints nothing and exits 0

  # valid
  Scenario: Effect.map over Cache.make yielded in Effect.gen becomes a module-level memo and type-checks
    Given one generator with `yield* Effect.map(Cache.make(...), f)` and one with `yield* Cache.make(...).pipe(Effect.map(f))`,
      each reading the mapped function with `yield*`
    When the codemod runs
    Then each mapped value is declared at module level as `const <name> = ((cache) => ...)(memo(`
    And the output has no `map(memo(`, no `use(memo(` and no import from 'effect'
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: runners over Effect.map and Effect.flatMap become the function applied to the memo and type-check
    Given `Effect.runSync(Effect.map(Cache.make(...), f))`, `Cache.make(...).pipe(Effect.map(f), Effect.runSync)`,
      an awaited `Effect.runPromise(Effect.map(Cache.makeWith(...), f))` and `Effect.runPromise(Effect.flatMap(Cache.make(...), f))`
    When the codemod runs
    Then the output applies each function to `memo(` and has no `map(memo(`, no `run(memo(` and no import from 'effect'
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: pipe(Cache.make(...), Effect.runSync) leaves no pipe import
    Given `export const cache = pipe(Cache.make(...), Effect.runSync)` read by `Effect.runPromise(Cache.get(cache, 'a'))`
    When the codemod runs
    Then the output has `export const cache = memo(`, no `pipe` and no import from 'effect'
    And the output type-checks
    And a second run changes nothing

  # invalid
  Scenario: andThen, tap and a kept Effect.map are left for the user
    Given `yield* Effect.andThen(Cache.make(...), f)`, `yield* Effect.tap(Cache.make(...), f)` and
      `export const made = Effect.map(Cache.make(...), f)`
    When the codemod runs
    Then each construction is left as written and no `memo(` is written
    And the residual lists a `migrate-cache` `fallbackCacheShape` site for each
    And a second run changes nothing

  # exceptional
  Scenario: an Effect.map handed to Layer.effect is left for the user and the run does not throw
    Given `Layer.effect(Store, Effect.map(Cache.make(...), f))`
    When the codemod runs
    Then the construction is left as written, the residual lists a `migrate-cache` `fallbackCacheShape` site,
      and the run reports no write errors
```
