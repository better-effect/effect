# T-1386: migrate-cache never hands a memo to the op runner `run`

Task T-1386 (GAP, found by T-1381). The scenarios are also in the header of `packages/lint/test/rules/migrate-cache-memo-to-run.spec.ts`.

Why: `memo` returns the memoised function itself, not an op. Core `run(op, deps?, ctx?)` is the only runner (`runOrThrow` was dropped, DL-26) and resolves a `Result`. A construction handed to `run` was rewritten in place, so `run` received a plain function it cannot run. Dropping `run` is not right either: the code reads a `Result` (`kind`, `value`) and would then get the function. `ok(memo(...))` keeps the type but is a guess about half-migrated code, and it adds a wrapper nobody would write. No rewrite is known to be right, so the rule reports the existing fallback `fallbackCacheShape` (no fix, guide link `#cache-memo`).

```gherkin
Feature: migrate-cache does not rewrite a construction that core `run` receives

  Background:
    Given a file that imports `Cache`, `Duration`, `Effect` and `Exit` from 'effect'

  # valid
  Scenario: calls that are not the core runner keep the rewrite
    Given `Cache.make(...)` passed to `register(...)` or to `runAll(...)`, or the one argument of an awaited `use`
    When the rule runs with --fix
    Then it reports `autoMemo` (or `autoMemoHoist` in an op body) and writes `memo(...)` as before

  # invalid
  Scenario: a construction handed to `run` is a fallback
    Given `await run(Cache.make(...))` in an op body or in a plain async function, `run(Cache.make(...))` without
      `await`, `return run(Cache.make(...))`, or `run` with deps and a run context after the construction
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # invalid
  Scenario: every spelling of the core runner is recognised
    Given `run` imported from '@better-effect/core' under another local name, the alias `runOp` that the codemod
      writes when the file declares its own `run`, or the construction as a later argument of `run`
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # exceptional
  Scenario: a construction that cannot become memo keeps its own fallback inside `run`
    Given `await run(Cache.make(...))` whose time to live cannot be read, or whose lookup is a call, or whose result is
      destructured
    When the rule runs with --fix
    Then it reports only `fallbackTtl` on the value, or only `fallbackCacheShape`, once, and changes nothing
```
