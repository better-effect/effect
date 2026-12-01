Feature: upgrade polish loop (a bounded, fenced harness loop over check batches)
  As a developer whose migrated project still has findings that no rule can rewrite
  I want an optional loop where my own AI harness fixes one batch of findings per round
  So that findings go down round by round, every round is one small commit, and no test is ever weakened to get there

  Background:
    Given a PolishHarness port with a fake in the tests (no AI program, no network)
    And a git port with a fake that records commits and discards
    And a batch source that reports how many findings are left and the text of the next batch
    And the round limit default is the named constant MIGRATION_DEFAULTS.polishMaxRounds

  @DL-31 @CC-15
  Scenario: the default round limit is a named constant of 5
    When the package entry of @better-effect/cli is loaded
    Then MIGRATION_DEFAULTS.polishMaxRounds is 5
    And MIGRATION_DEFAULTS cannot be changed at run time

  @DL-31
  Scenario: the loop is off by default and never runs the harness
    Given polish options with no harness, or with harness "off"
    When the polish loop is asked to run
    Then it resolves with nothing
    And the harness was not started, the batch source was not read and git saw no commit

  @DL-31 @DL-49
  Scenario: no findings at the start means no round
    Given the batch source reports 0 findings
    When the loop runs
    Then no round ran and the harness was not started
    And it stopped because of "zero-findings" and the exit code is 0

  @DL-31 @DL-49
  Scenario: each round fixes one batch, commits it and checks again until zero
    Given 25 findings, and a harness whose rounds leave 15, then 5, then 0
    When the loop runs
    Then three rounds ran, each with findingsBefore and findingsAfter as above
    And the harness got the batch text of that round, the repository path and the round number, starting at 1
    And git saw one commit per round, three in all, and no discard
    And it stopped because of "zero-findings" and the exit code is 0

  @DL-31 @CC-15
  Scenario: the loop stops at the round limit with findings left
    Given 40 findings and a harness that fixes 5 per round
    When the loop runs with the default limit
    Then five rounds ran and five commits were made
    And it stopped because of "max-rounds" and the exit code is 1

  @DL-31
  Scenario: the round limit can be lowered
    Given 40 findings, a harness that fixes 5 per round and maxRounds 2
    When the loop runs
    Then two rounds ran and it stopped because of "max-rounds"

  @DL-31
  Scenario: a round that does not lower the number of findings is thrown away and ends the loop
    Given 10 findings and a harness whose first round leaves 10
    When the loop runs
    Then that round is in the report with findingsBefore 10 and findingsAfter 10
    And git saw a discard and no commit for it
    And it stopped because of "no-progress" and the exit code is 1

  @DL-31
  Scenario: the report names the harness, its version, the prompt and the starting commit
    Given a harness "claude-code" version "2.1.0" with prompt file "prompts/claude-code.md" and hash "abc123", and git head "f00dcafe"
    When the loop runs
    Then the result has harness, harnessVersion, promptFile, promptHash and gitBeforePolish "f00dcafe" with those values

  @DL-31
  Scenario: the files each round changed are listed, sorted
    Given a round in which the harness changed src/b.ts and src/a.ts
    When the loop runs
    Then that round lists filesChanged as src/a.ts, src/b.ts

  @DL-56 @MR-25
  Scenario Outline: a weakened or deleted test is a fence violation
    Given a test file with an assertion, a harness round that <change>
    When the loop runs
    Then the round is discarded and not committed
    And it stopped because of "fence-violated", the violation names the file, and the exit code is 4
    And assertionsUnchanged is false

    Examples:
      | change                                              |
      | removes an assertion line                           |
      | adds it.skip to a test                              |
      | adds it.todo for a test                             |
      | replaces toEqual(...) by toBeTruthy()               |
      | replaces an assertion by expect.anything()          |
      | deletes the test file                               |

  @DL-56
  Scenario: a fence violation keeps the commits of earlier rounds
    Given 20 findings, a first round that fixes 10 and a second round that removes an assertion
    When the loop runs
    Then one commit exists (round 1), the second round is discarded and the result stops with "fence-violated"
    And both rounds are in the report

  @DL-56
  Scenario: a test marked as tied to the old library may be rewritten and is listed
    Given the test file "test/legacy.spec.ts" is marked as tied to old internals and a round rewrites its assertion lines
    When the loop runs
    Then the round is committed
    And testsRewritten lists "test/legacy.spec.ts" with a testId and a reason
    And assertionsUnchanged is false

  @DL-56
  Scenario: a marked test still may not be skipped or deleted
    Given "test/legacy.spec.ts" is marked and a round adds it.skip to it, or deletes it
    When the loop runs
    Then the round is discarded and the loop stops with "fence-violated" and exit code 4

  @DL-56
  Scenario: a test that is not marked and is only extended is fine
    Given a round that adds a new test file and appends assertions to an existing test file, and edits a source file
    When the loop runs
    Then the round is committed and testsRewritten is empty and assertionsUnchanged is true

  @DL-31
  Scenario: an edit under the report folder is a fence violation with exit 1
    Given a round that changes be-migration/report.json
    When the loop runs
    Then the round is discarded, it stopped because of "fence-violated" and the exit code is 1

  @DL-31
  Scenario: a harness that fails to run ends the loop with exit 3 and a report
    Given a harness that rejects in round 2 after round 1 was committed
    When the loop runs
    Then the half-edited tree of round 2 is discarded, round 1 stays committed
    And it stopped because of "harness-failed", the report keeps round 1 and the exit code is 3

  @DL-31
  Scenario Outline: a bad round limit is refused before anything runs
    Given maxRounds <value>
    When the loop runs
    Then it rejects with a message naming maxRounds
    And the harness was not started

    Examples:
      | value |
      | 0     |
      | -1    |
      | 2.5   |

  @DL-31
  Scenario: a failing batch source or a failing commit is not swallowed
    Given a batch source that throws, or a git commit that throws
    When the loop runs
    Then it rejects with that error

  @DL-49 @SP-agent-order
  Scenario: the batch text is the first 10 findings in stable order plus the number left
    Given 12 findings discovered in two different orders
    When the batch of each is built
    Then both batches are identical, hold 10 finding lines in file and line order and end with "10 of 12 findings shown, 2 left. Fix these, commit, run again."
    And the total is 12

  @DL-31
  Scenario: git runs through the exec port in the project folder
    Given the exec-based git port and a scripted exec
    When it reads the head, lists changes, commits and discards
    Then every process ran in the project folder with git
    And the commit used the given message
    And a discard restores tracked files and removes untracked ones

  @DL-31 @DL-56
  Scenario: upgrade runs the loop only when asked, and checks again afterwards
    Given an upgrade run whose check finds 3 findings, polish options with a fake harness that clears them, and a fake git
    When upgrade runs
    Then the harness ran once, the check ran again after it, and the exit code is 0
    And report.json and upgrade.json hold the polish result and a testsRewritten list

  @DL-31
  Scenario: upgrade without polish options leaves the run unchanged
    Given the same run without polish options
    When upgrade runs
    Then the exit code is 1, the harness was not started and the report has no polish section

  @DL-56
  Scenario: a fence violation inside upgrade turns the exit code into 4
    Given polish options whose harness weakens a test
    When upgrade runs
    Then the exit code is 4 and the report holds the polish result with "fence-violated"
