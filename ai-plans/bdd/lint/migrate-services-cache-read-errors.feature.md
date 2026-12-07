# T-1400: the run wrapper of a runtime that reads a cache states the failures of the lookup

Task T-1400 (GAP, found by T-1398). The scenarios are also in the header of `packages/lint/test/rules/migrate-services-cache-read-errors.spec.ts` (rule `migrate-services`).

Why: `rt.runPromise(Cache.get(c, 'a'))` became `run(op(...)(async ({ use }) => use(provide(c('a'), await use(rt.deps)))), {})` with no `errors` entry, so tsc reported `use: error not declared` as soon as the lookup could fail. The wrapper is written where the read stands, so any name visible at the read is visible in its spec.

```gherkin
Feature: the wrapper of a runtime run over a cache read lists the failures of the lookup

  Background:
    Given a file with `const rt = ManagedRuntime.make(layer)` and the import of `Cache`, `Effect`, `Layer`, `ManagedRuntime` from 'effect'

  # valid
  Scenario: a read of a module cache built by a runner gives the wrapper an errors entry
    Given `export const c = Effect.runSync(Cache.make(...))` and `export const out = rt.runPromise(Cache.get(c, 'a'))`
    When migrate-services runs with --fix
    Then the wrapper is `op<{ errors: ErrorOf<ReturnType<typeof c>> }>('sample_L<line>')(...)` around `provide(Cache.get(c, 'a'), await use(rt.deps))`

  # valid
  Scenario: a call of a memo gives the wrapper the same entry
    Given `const c = memo(...)` (the form migrate-cache has written when this rule runs again) and `await rt.runPromise(c('a'))` in an async function
    When migrate-services runs with --fix
    Then the wrapper has `errors: ErrorOf<ReturnType<typeof c>>`, and `unwrap(await run(...))` is written as before

  # invalid
  Scenario: any other operand keeps a wrapper without a spec
    Given `rt.runPromise(handler(ids))`, `rt.runPromise(Cache.get(store, 'a'))` for a parameter `store`,
      `rt.runPromise(c('a'))` for a `c` that is not a memo, and `rt.runPromise(Cache.get(c, 'a'))` where the file declares `c` twice
    When migrate-services runs with --fix
    Then the wrapper is written as before, with no spec

  # exceptional
  Scenario: a one-argument Cache.get is not a read of a cache
    Given `rt.runPromise(Cache.get(c))`
    When migrate-services runs with --fix
    Then the wrapper is written as before, with no spec
```
