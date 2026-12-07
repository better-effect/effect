Feature: check finds copy-pasted code (jscpd step)
  As a developer or an agent that migrated a project away from Effect
  I want `better-effect check` to report blocks of code that appear twice
  So that the migration does not leave two copies of the same logic behind

  Background:
    Given a project in a temp directory with real files
    And the duplicate detector runs through the Exec port and writes a JSON report that the step reads back
    And the thresholds are the named constants CHECK_DEFAULTS.duplicateMinTokens (50) and CHECK_DEFAULTS.duplicateMinLines (5) of @better-effect/lint
    And only the folders src, airlocks and policies are scanned, and only those that exist

  @DL-42 @EA-03
  Scenario: the thresholds are named constants
    When the package entry of @better-effect/lint is loaded
    Then CHECK_DEFAULTS.duplicateMinTokens is 50 and CHECK_DEFAULTS.duplicateMinLines is 5
    And the detector is started with exactly those two numbers

  @DL-42
  Scenario: a duplicated block gives one finding that names both places
    Given src/a.ts lines 3 to 12 repeat src/b.ts lines 20 to 29
    When check runs
    Then there is one entry with the rule jscpd/duplicate, on src/a.ts at line 3
    And its message names src/a.ts:3-12 and src/b.ts:20-29 and tells to move the block into one shared function

  @DL-42 @Q-LT-21
  Scenario: the duplicate is a warning in the default mode
    Given the same duplicate
    When check runs without strict
    Then the entry is a warning, there is no finding and the exit code is 0

  @DL-42 @Q-LT-21
  Scenario: strict turns the duplicate into an error
    Given the same duplicate
    When check runs with strict
    Then the entry is a finding and the exit code is 1

  @DL-42
  Scenario: two duplicated blocks give two entries
    Given two different duplicated blocks
    When check runs
    Then there are two jscpd/duplicate entries, one per block

  @DL-42
  Scenario: a project without repeated code is silent
    Given the detector reports no duplicate
    When check runs
    Then there is no jscpd entry, the exit code is 0 and the detector ran once

  @DL-42
  Scenario: airlocks and policies are scanned next to src
    Given the folders src, airlocks and policies exist
    When check runs
    Then the detector gets all three folders

  @DL-42
  Scenario: a folder that does not exist is not scanned
    Given only src exists
    When check runs
    Then the detector gets src alone

  @DL-42
  Scenario: with none of the folders the detector is not started
    Given the project has no src, airlocks or policies folder
    When check runs
    Then the detector is not started and there is no jscpd entry

  @DL-42
  Scenario: tests are ignored
    Given the detector is asked to ignore spec and test files
    And its report holds a duplicate between src/a.ts and src/a.spec.ts
    When check runs
    Then there is no jscpd entry

  @DL-42 @EA-03
  Scenario: a missing detector is one warning and never an error
    Given the detector cannot be started (exit code 127)
    When check runs with strict
    Then there is one warning with the rule jscpd/unavailable, no finding and the exit code is 0

  @DL-42
  Scenario: a detector that fails without a report is one warning
    Given the detector exits with code 2 and writes no report
    When check runs
    Then there is one jscpd/unavailable warning that names the exit code

  @DL-42
  Scenario: an unreadable report is one warning
    Given the detector exits with 0 and writes a report that is not JSON
    When check runs
    Then there is one jscpd/unavailable warning and no finding

  @DL-42
  Scenario: the report is removed after the run
    Given a duplicate
    When check runs
    Then the report folder is gone afterwards

  @DL-42
  Scenario: the command prints the duplicate as a warning line
    Given a duplicate
    When the check command runs without strict
    Then a line starting with "warning: src/a.ts:3: jscpd/duplicate" is printed and the exit code is 0
