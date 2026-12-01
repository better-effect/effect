Feature: bench names tests the same on both sides when the temp directory is a symlink
  As a developer on macOS, where the temp directory is a symlink to another path
  I want the before and after sides to report test ids relative to their project
  So that two identical test suites compare as equal and bench does not exit 4

  Background:
    Given the test runner reports each test file by its resolved (real) path
    And a test id is the file relative to the side root, then " > " and the test name

  @T-1280
  Scenario: a file reported through a symlinked root is relative to the root
    Given the side root "/var/x" resolves to "/private/var/x"
    And the runner reports the file "/private/var/x/test/a.test.ts"
    When the tests run
    Then the id is "test/a.test.ts > adds"

  @T-1280
  Scenario: a file reported under the plain root is still relative to the root
    Given the side root "/var/x" resolves to "/private/var/x"
    And the runner reports the file "/var/x/test/a.test.ts"
    When the tests run
    Then the id is "test/a.test.ts > adds"

  @T-1280
  Scenario: a file outside the root keeps its absolute path
    Given the side root "/var/x" resolves to "/private/var/x"
    And the runner reports the file "/elsewhere/test/a.test.ts"
    When the tests run
    Then the id is "/elsewhere/test/a.test.ts > adds"

  @T-1280
  Scenario: a root that cannot be resolved falls back to the plain prefix check
    Given resolving the side root fails
    And the runner reports the files "/var/x/test/a.test.ts" and "/private/var/x/test/b.test.ts"
    When the tests run
    Then the first id is "test/a.test.ts > adds"
    And the second id stays absolute

  @T-1280
  Scenario: the before worktree is created under the resolved temp directory
    Given the temp directory resolves to "/real-tmp"
    When the before worktree is added
    Then git worktree add gets a directory under "/real-tmp"

  @T-1280
  Scenario: an unresolvable temp directory falls back to the plain temp directory
    Given resolving the temp directory fails
    When the before worktree is added
    Then git worktree add gets a directory under the plain temp directory

Unit tests are generated from this BDD description.
