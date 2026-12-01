Feature: the command is spelled better-effect
  As a developer or an agent who runs the migration tool from a shell
  I want the installed command, its help and every message to use the one name better-effect
  So that what I read in a hint, a finding or the guide is exactly what I type, with no abbreviation to learn

  Background:
    Given the package @better-effect/cli in the workspace
    And user decision D-H7-07: the old short name is dropped outright, no alias is kept
    And the finding suffix and the catalogue texts are covered by the catalogue feature (packages/lint/test/catalogue.spec.ts)

  @DL-49 @D-H7-07
  Scenario: the package installs exactly one command, better-effect
    When the package manifest of @better-effect/cli is read
    Then its bin field has exactly one key, "better-effect"
    And that key points at ./dist/main.js
    And the description does not start with the old short name

  @DL-49 @D-H7-07
  Scenario: help names better-effect
    When the command runs with --help
    Then the exit code is 0
    And the usage text starts with "Usage: better-effect <command> [options]"

  @DL-49 @D-H7-07
  Scenario: an unknown option of check shows the check usage with the full name
    When the command runs with check --frobnicate
    Then the exit code is 2
    And stderr says "Usage: better-effect check"

  @DL-49 @D-H7-07
  Scenario: an unknown option of bench shows the bench usage with the full name
    When the command runs with bench --frobnicate
    Then the exit code is 2
    And stderr says "Usage: better-effect bench"

  @DL-49 @D-H7-07
  Scenario: an unknown option of upgrade points at the help of the full name
    When the command runs with upgrade --frobnicate
    Then the exit code is 2
    And stderr says "Run better-effect --help"

  @DL-49 @D-H7-07
  Scenario: report without a written report says to run better-effect upgrade first
    Given a working directory without a migration report
    When the command runs with report
    Then the exit code is 2
    And stderr says to run "better-effect upgrade" first

  @PC-115 @D-H7-07
  Scenario: no source text of the command names the old short command
    When every source file of @better-effect/cli is read
    Then none of them spells a command as the old short name followed by check, upgrade, bench, report, an option or <command>

