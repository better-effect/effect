# T-1381: migrate-cache never hands a memo to `use`

Task T-1381 (GAP, found by T-1376). The scenarios are also in the header of `packages/lint/test/rules/migrate-cache-memo-to-use.spec.ts`.

Why: the rule drops `await use(...)` around a construction because `memo` returns the memoised function itself, not an op. It may drop the wrapper only when the construction is the one argument of an awaited `use` call. Any other `use` call around the construction (not awaited, a second argument, the construction in a later position) would keep the call and pass it a plain function, which `use` cannot run. Neither keeping nor dropping that call is known to be right, so the rule reports the existing fallback `fallbackCacheShape` (no fix, guide link `#cache-memo`).

```gherkin
Feature: migrate-cache rewrites a construction inside `use` only when it can drop the `use` call

  Background:
    Given a file that imports `Cache`, `Duration`, `Effect` and `Exit` from 'effect'

  # valid
  Scenario: the single awaited `use` argument is still rewritten
    Given `const cache = await use(Cache.make(...))` in an op body, or `await ctx.use(Cache.make(...))` in a plain
      async function, or `Cache.make(...)` passed to a call that is not named `use`
    When the rule runs with --fix
    Then it reports `autoMemoHoist` (op body) or `autoMemo` and no `use(memo(` remains

  # invalid
  Scenario: a `use` call that is not awaited is a fallback
    Given `use(Cache.make(...))`, `ctx.use(Cache.make(...))`, `ctx['use'](Cache.make(...))` or
      `return use(Cache.make(...))` without `await`
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # invalid
  Scenario: a `use` call with more than one argument is a fallback
    Given `await use(Cache.make(...), 2)`, `await ctx.use(Cache.make(...), 2)` or `await use(other, Cache.make(...))`
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # exceptional
  Scenario: a construction that cannot become memo keeps its own fallback inside `use`
    Given `use(Cache.make(...))` without `await` whose time to live cannot be read, or whose lookup is a call
    When the rule runs with --fix
    Then it reports only `fallbackTtl` on the value, or only `fallbackCacheShape`, once, and changes nothing
```
