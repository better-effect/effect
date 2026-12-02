Feature: Tests are frozen after the RED commit
  A GREEN task may change implementation files only. The guard compares the repository
  against the RED commit and fails when any frozen path changed.
  Frozen paths: anything under a "test/" or "fixtures/" or "fixture/" or "__snapshots__/" folder,
  any "*.spec.ts", any "*.feature.md", and everything under "tools/lint-fixtures/".
  The package folder "packages/test/" is not a test folder, while a "test/" folder inside it is (Q49).

  Scenario: [FT-01] nothing changed since the RED commit
    Given a git repository whose HEAD is the RED commit and a clean working tree
    When the guard runs with the RED sha
    Then it exits 0 and prints "frozen paths unchanged"

  Scenario: [FT-02] only implementation files changed
    Given "src/a.ts" was modified and committed after the RED commit
    When the guard runs with the RED sha
    Then it exits 0

  Scenario: [FT-03] a spec file was modified in the working tree
    Given "test/a.spec.ts" was edited but not committed
    When the guard runs with the RED sha
    Then it exits 1 and lists "test/a.spec.ts"

  Scenario: [FT-04] a new untracked test file appeared
    Given an untracked file "pkg/test/new.spec.ts"
    When the guard runs with the RED sha
    Then it exits 1 and lists "pkg/test/new.spec.ts"

  Scenario: [FT-05] a fixture was deleted in a later commit
    Given "tools/lint-fixtures/clean/x.ts" was deleted and committed after the RED commit
    When the guard runs with the RED sha and the "--committed" flag
    Then it exits 1 and lists "tools/lint-fixtures/clean/x.ts"

  Scenario: [FT-06] committed-only mode ignores the working tree
    Given "test/a.spec.ts" was edited but not committed
    When the guard runs with the RED sha and "--committed"
    Then it exits 0

  Scenario: [FT-07] ignored feature files are checked through a recorded manifest
    Given "ai-plans/bdd/core/op.feature.md" exists and is git-ignored
    And the guard ran with the RED sha and "--record"
    When the feature file is edited and the guard runs with the RED sha
    Then it exits 1 and lists "ai-plans/bdd/core/op.feature.md"

  Scenario: [FT-08] unchanged feature files pass the manifest check
    Given a manifest recorded for the RED sha and no feature edits
    When the guard runs with the RED sha
    Then it exits 0

  Scenario: [FT-09] missing manifest is a warning, not a failure
    Given no manifest exists for the RED sha
    When the guard runs with the RED sha
    Then it exits 0 and prints a warning containing "no BDD manifest"

  Scenario: [FT-10] the sha argument is required
    When the guard runs with no arguments
    Then it exits 2 and prints usage

  Scenario: [FT-11] an unknown sha is rejected
    When the guard runs with "deadbeef"
    Then it exits 2 and prints "unknown commit"

  Scenario: [FT-12] running outside a git repository is rejected
    Given a temporary folder that is not a git repository
    When the guard runs with any sha
    Then it exits 2

  Scenario: [FT-13] path classification
    Then "packages/core/test/op.spec.ts", "packages/core/test/helpers.ts", "x/fixtures/a.json", "a.feature.md", "tools/lint-fixtures/clean/a.ts" are frozen
    And "packages/core/src/op.ts", "packages/core/src/testing.ts", "tools/scripts/x.ts" are not frozen

  @Q49
  Scenario: [FT-14] the packages/test package folder is not frozen, its test folders are
    Given paths of the "@better-effect/test" package folder and paths of test folders, fixtures, snapshots, specs and feature files
    When the guard classifies them
    Then "packages/test/src/fake-clock.ts", "packages/test/src/index.ts", "packages/test/package.json", "packages/test/README.md" and "packages/test/rstest.config.ts" are not frozen
    And "packages/test/test/clock-contract.spec.ts", "packages/test/test/support/x.ts", "packages/core/test/clock.spec.ts", "packages/test/fixtures/x", "packages/test/src/__snapshots__/a.snap", "packages/test/src/fake.spec.ts", "tools/scripts/test/x.spec.ts", "tools/lint-fixtures/x", "ai-plans/bdd/test/fake-clock.feature.md" and "test/a.ts" are frozen

  @Q49
  Scenario: [FT-15] only the packages/test folder itself is exempt
    Given "packages/testing/test/a.ts", "x/packages/test/a.ts" and "packages/test/src/test/x.ts", which only look like the package folder or hold a test folder inside it
    When the guard classifies them
    Then all three are frozen

  @Q49
  Scenario: [FT-16] no other tracked path changes its classification
    Given every path that "git ls-files" lists in this repository
    And a copy of the four frozen patterns of main at 83b2197 as the reference
    When the guard classifies each path
    Then the list of tracked paths is not empty
    And every path outside "packages/test/" gets the same answer as the reference
    And every path that gets another answer starts with "packages/test/", is not under "packages/test/test/" and is not frozen now

  @Q49
  Scenario: [FT-17] a GREEN change to the test package source passes the guard
    Given a git repository whose RED commit holds "packages/test/src/a.ts", "packages/test/package.json" and "packages/test/test/a.spec.ts"
    And a later commit changes "packages/test/src/a.ts" and "packages/test/package.json"
    When the guard runs with the RED sha and "--committed"
    Then it exits 0 and prints "frozen paths unchanged"
    When another commit also changes "packages/test/test/a.spec.ts" and the guard runs the same way
    Then it exits 1 and lists "packages/test/test/a.spec.ts" and no "packages/test/src" path
