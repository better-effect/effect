Feature: the multi-pass codemod migrates the statements of ops whose use is aliased or renamed (T-1413)
  As the migration CLI
  I want the rules that read `use` (clock movers, exit, cache construction) to find it under the name the op body binds it to
  So that a nested op whose context migrate-gen renamed to `use2` (T-1391) and an already migrated op that destructures `{ use: step }` are migrated like a plain `{ use }` op, and the result type-checks

  Background:
    Given a real project with the workspace packages linked
    And one source file with an outer generator and a nested generator that runs `Effect.exit` and reads it with `Exit.isFailure`
    And in the same file an already migrated op `async ({ use: step })` that holds a `Cache.make(...)` with a time to live, `TestClock.adjust(...)` of a file level `fakeClock(...)`, and the same `Effect.exit` with its kind checks
    And the real lint plugin with every migrate rule

  @T-1413
  Scenario: the nested op and the aliased op are migrated through their own names (valid)
    When the codemod runs to a fixed point
    Then there is no error, the nested op reads its context as `use: use2` and settles through `use2(settle(poll))`, the aliased op settles through `step(settle(poll))` and moves the clock with `clock.advance(2_000)`, the cache is a module level `memo(...)`, and no `Effect.exit`, `Exit.isFailure`, `TestClock.adjust` or `Cache.make` is left

  @T-1413
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1413
  Scenario: the migrated file type-checks (valid)
    Given the file after both runs
    When tsc checks the project
    Then it reports nothing

  @T-1413
  Scenario: the outer op keeps its own use and the nested op does not call it (exceptional)
    Given the same file
    When the codemod runs
    Then the outer body still reads `await use(poll)` and `await use(inner)`, and the nested body holds no `use(` call

Unit tests are generated from this BDD description.
