# T-1400: the codemod states the failures of a fallible cache lookup in the op spec and the output type-checks

Task T-1400 (GAP, found by T-1394, T-1398 and T-1399). The scenarios are also in the header of `packages/cli/test/codemod-gen-fallible-lookup-errors.spec.ts`.

Why: after the codemod, `await use(c('a'))` in `op('main')`, `await use(((cache) => cache('a'))(memo(...)))` and `use(provide(c('a'), await use(rt.deps)))` stood in ops without an `errors` entry, so a lookup that fails with `Error` gave `use: error not declared`. Each of those three specs avoided the shape with an infallible lookup. "Type-checks" means `tsc --noEmit -p tsconfig.json` prints nothing and exits 0.

```gherkin
Feature: a fallible cache lookup is declared in the op that reads it

  Background:
    Given a real project in a temp directory with a strict tsconfig and the workspace packages linked
    And the real plugin and real ports
    And `fetchItem` returns an Effect that can fail with `Error`

  # valid
  Scenario: a generator reading a module cache built by a runner declares the lookup failure
    Given `export const c = Effect.runSync(Cache.make(...))` and `export const d = Cache.makeWith(...).pipe(Effect.runSync)`
    And a generator reading both with `yield* Cache.get(...)`
    When the codemod runs
    Then the op is `op<{ errors: ErrorOf<ReturnType<typeof c>> | ErrorOf<ReturnType<typeof d>>; deps: ... }>('main')`
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: a flatMap over a construction in a generator declares the lookup failure
    Given generators with `yield* Effect.flatMap(Cache.make(...), (cache) => Cache.get(cache, 'a'))`, the same with `Cache.makeWith`, and the piped form `Cache.make(...).pipe(Effect.flatMap(...))`
    When the codemod runs
    Then each op has `errors: ErrorOf<ReturnType<typeof fetchItem>>` and the read is `((cache) => cache('a'))(memo(`
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: the run wrapper of a ManagedRuntime read declares the lookup failure
    Given `const rt = ManagedRuntime.make(layer)`, `export const c = rt.runSync(Cache.make(...))` and `export const out = rt.runPromise(Cache.get(c, 'a'))`
    And an async function with `const local = await rt.runPromise(Cache.make(...))` and `await rt.runPromise(Cache.get(local, 'a'))`
    When the codemod runs
    Then each wrapper is `op<{ errors: ErrorOf<ReturnType<typeof <memo>>> }>('...')` around `provide(<memo>('a'), await use(rt.deps))`
    And the output type-checks
    And a second run changes nothing

  # invalid
  Scenario: a lookup the spec cannot name keeps the gap visible
    Given a flatMap whose lookup has a block body, and a flatMap whose callback does more than read the cache
    When the codemod runs
    Then the op has no `errors` entry for the read
    And tsc still reports `use: error not declared` for it (the gap is shown, not hidden)
    And a second run changes nothing

  # exceptional
  Scenario: a read of a member path cache is left as before and the run does not throw
    Given `Cache.get(caches.a, 'k')` in a generator where `caches` is a parameter
    When the codemod runs
    Then the run reports no write errors and the op has no `errors` entry for the read
```
