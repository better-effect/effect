# T-1399: migrate-cache applies Effect.map / Effect.flatMap over a construction to the memo

Task T-1399 (GAP, found by T-1394). The scenarios are also in the header of `packages/lint/test/rules/migrate-cache-effect-map.spec.ts`.

Why: `Cache.make` / `Cache.makeWith` only allocates an empty cache; it never fails and never suspends. So `Effect.map(C, f)` read once (by `yield*`, `await use(...)`, `Effect.runSync` or an awaited `Effect.runPromise`) yields `f(cache)`, and `Effect.flatMap(C, f)` run once (by `yield*`, `use`, any Effect runner or core `run`) is the effect `f(cache)`. The rule wrote the memo inside the combinator instead, and migrate-combinators then handed a `Memoized` to core `map` / an op. An effect kept for later would share one cache across its runs if the memo were built once, and `andThen` / `tap` need the cache twice or a guess about `f`, so those report the existing fallback `fallbackCacheShape`. `C.pipe(...)` is a fallback too: the codemod unfolds it with migrate-pipe first, so a `yield*` of it reaches migrate-gen and the T-1317 hoist.

```gherkin
Feature: migrate-cache applies Effect.map / Effect.flatMap to the memo, or reports a fallback

  Background:
    Given a file that imports `Cache`, `Effect` and `Layer` from 'effect'

  # valid
  Scenario: Effect.map read once becomes the function applied to the memo
    Given `Effect.runSync(Effect.map(Cache.make(...), f))`, `await Effect.runPromise(Effect.map(Cache.make(...), f))` in
      a plain async function, or `yield* Effect.map(Cache.make(...), f)` in a generator
    When the rule runs with --fix
    Then it reports `autoMemo` and writes `f(memo(...))` in place of the runner (and its `await`) or of the `yield*`
    And an arrow or function expression `f` is wrapped in parentheses

  # valid
  Scenario: Effect.map awaited through use in an op body moves to module level
    Given `const get = await use(Effect.map(Cache.make(...), f))` in an op body, where `f` reads nothing of the op
    When the rule runs with --fix
    Then it reports `autoMemoHoist`, writes `const get = f(memo(...));` before the op and removes the declaration
    And `return await use(Effect.map(Cache.make(...), f))` in an op body reports `autoMemo` and becomes `return f(memo(...))`

  # valid
  Scenario: Effect.flatMap run in place becomes the effect of the function applied to the memo
    Given `Effect.flatMap(Cache.make(...), f)` as the operand of `yield*`, of `await use(...)`, of an Effect runner (with
      or without options) or of core `run`
    When the rule runs with --fix
    Then it reports `autoMemo` and writes `f(memo(...))` in place of the flatMap call, keeping the reader

  # valid
  Scenario: every spelling of the combinator is recognised
    Given the combinator as `E.map` with `Effect` imported as `E`, or as `map` imported from 'effect/Effect'
    When the rule runs with --fix
    Then it reports `autoMemo` and writes `f(memo(...))`

  # invalid
  Scenario: a combinator result that is not read once is a fallback
    Given `const made = Effect.map(Cache.make(...), f)`, `Layer.effect(Tag, Effect.map(Cache.make(...), f))`,
      `Effect.runSyncExit(Effect.map(Cache.make(...), f))`, a not awaited `Effect.runPromise(Effect.map(...))`, or
      `const program = Effect.flatMap(Cache.make(...), f)`
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # invalid
  Scenario: andThen, tap, a pipe method and a combinator with other operands are a fallback
    Given `yield* Effect.andThen(Cache.make(...), f)`, `yield* Effect.tap(Cache.make(...), f)`,
      `yield* Cache.make(...).pipe(Effect.map(f))`, `Effect.runSync(Cache.make(...).pipe(Effect.map(f)))`,
      `Cache.make(...).pipe(Effect.runSync, Effect.map(f))` or `Effect.runSync(Effect.map(Cache.make(...), ...fns))`
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # exceptional
  Scenario: a construction that cannot become memo keeps its own fallback inside a combinator
    Given `Effect.runSync(Effect.map(Cache.make(...), f))` whose time to live cannot be read, or whose lookup is a call
    When the rule runs with --fix
    Then it reports only `fallbackTtl` on the value, or only `fallbackCacheShape`, once, and changes nothing

  # exceptional
  Scenario: a mapped memo that reads a name of the op body stays in place
    Given `const get = await use(Effect.map(Cache.make(...), (cache) => [prefix, cache]))` in an op body that declares
      `prefix`
    When the rule runs with --fix
    Then it reports `autoMemo` and the op body holds `const get = ((cache) => [prefix, cache])(memo(...))`
```
