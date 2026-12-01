Feature: the before worktree of bench and upgrade follows a project that lives in a subdirectory of the git root
  As a developer whose project is a package inside a larger repository
  I want the before side to be installed and measured in the same package path as my working tree
  So that better-effect bench and upgrade work when package.json is not at the git root

  Background:
    Given the git worktree of HEAD is added under a temp directory
    And the project path relative to the git root comes from git rev-parse --show-prefix

  @T-1010
  Scenario: a project at the git root installs in the worktree root
    Given git rev-parse --show-prefix prints an empty line
    When the before worktree is added
    Then the install runs in the worktree root
    And the before side path is the worktree root

  @T-1010
  Scenario: a project in a subdirectory installs and is measured in the same subdirectory of the worktree
    Given git rev-parse --show-prefix prints "lambda/stripe-webhook-router/"
    When the before worktree is added
    Then the install runs in <worktree root>/lambda/stripe-webhook-router
    And the before side path is <worktree root>/lambda/stripe-webhook-router
    And the worktree root is kept separately for removal

  @T-1010
  Scenario: removing the before worktree of a subdirectory project removes the worktree root
    Given a before worktree of a project in "lambda/stripe-webhook-router/"
    When the worktree is removed
    Then git worktree remove gets the worktree root, not the project subdirectory

  @T-1010
  Scenario: a failing install of a subdirectory project removes the worktree root
    Given git rev-parse --show-prefix prints "lambda/stripe-webhook-router/"
    And the install exits 1 with ERR_PNPM_NO_PKG_MANIFEST
    When the before worktree is added
    Then it fails naming the install command
    And git worktree remove gets the worktree root

  @T-1010
  Scenario: a failing git rev-parse stops before any worktree is added
    Given git rev-parse --show-prefix exits 128 with "not a git repository"
    When the before worktree is added
    Then it fails naming git rev-parse and the git output
    And no git worktree add was run
