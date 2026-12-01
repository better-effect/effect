Feature: the multi-pass codemod is stable when an op's context members were renamed or aliased (T-1402)
  As the migration CLI
  I want rules that write `use(...)` into an existing op body to read the member's local name
  So that a nested op whose context migrate-gen renamed to `use2` (T-1391) still gets its catchCause, resource and fork rewrites, and the result type-checks

  Background:
    Given a real project with the workspace packages linked
    And one source file whose outer generator reads the clock and whose nested generator also reads the clock, then catches a cause, acquires a resource and forks a child
    And the real lint plugin with every migrate rule

  @T-1402
  Scenario: the nested op's rewrites are written through its renamed members (valid)
    When the codemod runs to a fixed point
    Then there is no error, the nested op reads its context as `use: use2`, no `Effect.catchCause`, `Effect.acquireRelease` or `Effect.forkChild` is left, and the nested body calls `use2(` for settle, resource and scope

  @T-1402
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1402
  Scenario: the migrated file type-checks (valid)
    Given the file after both runs
    When tsc checks the project
    Then it reports nothing

  @T-1402
  Scenario: the outer op's own members stay `use` and are not renamed by the nested rewrites (exceptional)
    Given the same file
    When the codemod runs
    Then the outer body still calls `use(` for its own statements and declares no other name for it

Unit tests are generated from this BDD description.
