Feature: check agent mode (one batch of findings per run)
  As an agent that fixes a migrated project round by round
  I want `check --agent` to print only the first few findings and say how many are left
  So that each round is small enough to fix, commit and review alone, and the next run shows the next batch

  Background:
    Given a project in a temp directory with real files
    And the batch size default is the named constant CHECK_DEFAULTS.agentBatchSize of @better-effect/lint
    And findings are ordered by severity, then file, then line (all findings of a run are errors, so file then line decides)

  @DL-49 @G3-CC-10 @CC-15
  Scenario: the default batch size is a named constant of 10
    When the package entry of @better-effect/lint is loaded
    Then CHECK_DEFAULTS.agentBatchSize is 10
    And CHECK_DEFAULTS cannot be changed at run time

  @DL-49 @G3-CC-10
  Scenario: 137 findings show the first 10 and the number left
    Given 137 findings
    When the batch of size 10 is taken
    Then 10 findings are shown, in file and line order
    And the last line is "10 of 137 findings shown, 127 left. Fix these, commit, run again."

  @DL-49
  Scenario: fewer findings than the batch size are all shown with 0 left
    Given 3 findings
    When the batch of size 10 is taken
    Then all 3 are shown
    And the last line is "3 of 3 findings shown, 0 left. Fix these, commit, run again."

  @DL-49
  Scenario: no findings give an empty batch
    Given no findings
    When the batch of size 10 is taken
    Then nothing is shown and the last line is "0 of 0 findings shown, 0 left. Fix these, commit, run again."

  @DL-49 @SP-agent-order
  Scenario: the order is by file, then line, and does not depend on discovery order
    Given findings found in the order b.ts:9, a.ts:20, a.ts:3, a package-level finding without a line in a.ts
    When the batch is taken
    Then the shown order is a.ts (no line), a.ts:3, a.ts:20, b.ts:9

  @DL-49
  Scenario: the same tree shown twice gives the same batch
    Given a project with 12 files that still import Effect
    When `check --agent` runs twice
    Then both runs print identical lines

  @DL-49
  Scenario: the command prints the batch of a real project
    Given a project with 12 files that still import Effect
    When `check --agent` runs
    Then 10 finding lines are printed, each in the usual "<file>:<line>: <rule>: <message>" format
    And the last line is "10 of 12 findings shown, 2 left. Fix these, commit, run again."
    And the files named are the first 10 in file order

  @DL-49
  Scenario: warnings are not part of a batch
    Given a project with a transitive Effect package in the lockfile and no findings
    When `check --agent` runs without strict
    Then no warning line is printed and the last line is "0 of 0 findings shown, 0 left. Fix these, commit, run again."

  @DL-49 @G3-CC-10
  Scenario: --batch-size changes the batch
    Given a project with 12 files that still import Effect
    When `check --agent --batch-size 3` runs
    Then 3 finding lines are printed and the last line is "3 of 12 findings shown, 9 left. Fix these, commit, run again."

  @DL-49
  Scenario: the exit code does not depend on the mode
    Given a project with findings, and a clean project
    When `check --agent` runs on each
    Then the first exits 1 and the second exits 0, the same as `check` without the flag

  @DL-49
  Scenario: the arguments are read
    When the arguments are --agent
    Then agent is true and no batch size is given
    When the arguments are --agent and --batch-size 3
    Then agent is true and the batch size is 3
    When there are no arguments
    Then the options hold no agent and no batch size

  @DL-49
  Scenario Outline: an invalid batch size is a usage error
    When the arguments are --agent --batch-size <value>
    Then the exit code is the usage exit code 2, the output names --batch-size and no check ran
    Examples:
      | value |
      | 0     |
      | -1    |
      | abc   |
      | 2.5   |
      | (missing) |

  @DL-49
  Scenario: --batch-size without --agent is a usage error
    When the arguments are --batch-size 3
    Then the exit code is 2 and the output says the option needs --agent

  @DL-49 @Q-LT-22
  Scenario: --agent cannot be combined with --json
    When the arguments are --agent --json
    Then the exit code is 2 and no check ran
