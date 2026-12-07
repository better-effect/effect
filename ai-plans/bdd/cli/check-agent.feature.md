Feature: check agent mode (one batch of findings per run)
  As an agent that fixes a migrated project round by round
  I want `check --format=agent` to print only the first few findings and say how many are left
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
    When `check --format=agent` runs twice
    Then both runs exit 1 and print 11 lines
    And the two runs print identical lines

  @DL-49 @Q41
  Scenario: the command prints the batch of a real project
    Given a project with 12 files that still import Effect
    When `check --format=agent` runs
    Then 10 finding lines are printed, each in the usual "<file>:<line>: <rule>: <message>" format
    And the last line is "2 more findings remain; fix this batch, commit, then run `better-effect check --format=agent` again."
    And the files named are the first 10 in file order

  @DL-49 @Q41
  Scenario: warnings are not part of a batch
    Given a project with a transitive Effect package in the lockfile and no findings
    When `check --format=agent` runs without strict
    Then no warning line is printed, the only line is "No findings remain." and the exit code is 0

  @DL-49 @G3-CC-10 @Q41
  Scenario: --batch-size changes the batch
    Given a project with 12 files that still import Effect
    When `check --format=agent --batch-size 3` runs
    Then 3 finding lines are printed
    And the last line is "9 more findings remain; fix this batch, commit, then run `better-effect check --format=agent --batch-size 3` again."

  @DL-49
  Scenario: the exit code does not depend on the mode
    Given a project with findings, and a clean project
    When `check --format=agent` runs on each
    Then the first exits 1 and the second exits 0, the same as `check` without the option

  @DL-49 @Q39 @Q40
  Scenario: the arguments are read
    When the arguments are --format=agent
    Then agent is true, json is false and no batch size is given
    When the arguments are --format=agent and --batch-size 3
    Then agent is true and the batch size is 3

  @Q39 @Q40
  Scenario: --format=text reads as the text output
    When the arguments are --format=text
    Then strict and json are false and the options hold no agent and no batch size

  Scenario: [regression] no arguments read as the text output
    When there are no arguments
    Then strict and json are false and the options hold no agent and no batch size

  @DL-49 @Q41 @PC-042
  Scenario Outline: an invalid batch size is a usage error
    When the arguments are --format=agent --batch-size <value>
    Then the exit code is the usage exit code 2 and no check ran
    And the output contains "--batch-size needs a whole number from 1 to 9007199254740991"
    Examples:
      | value                  |
      | 0                      |
      | -1                     |
      | abc                    |
      | 2.5                    |
      | (missing)              |
      | 9007199254740992       |
      | 9007199254740993       |
      | 1000000000000000000000 |
      | 400 nines              |

  @Q41 @PC-042
  Scenario: the largest batch size prints a command that reads back
    Given a project with 12 files that still import Effect
    When `check --strict --format=agent --batch-size 9007199254740991` runs
    Then 12 finding lines are printed
    And the last line is "This batch holds the last 12 findings; fix them, commit, then run `better-effect check --strict --format=agent --batch-size 9007199254740991` again to confirm that none remain."
    When the arguments of the printed command are read
    Then they give the same options as the arguments of the run

  @Q40
  Scenario Outline: --batch-size needs --format=agent
    When the command runs with <arguments>
    Then the exit code is 2, the output contains "--batch-size needs --format=agent" and no check ran
    Examples:
      | arguments                    |
      | --batch-size 3               |
      | --format=text --batch-size 3 |
      | --format=json --batch-size 3 |

  @Q39 @Q40
  Scenario: a bare --agent names --format=agent
    When the command runs with --agent
    Then the exit code is 2, the output contains "--agent is now --format=agent" and no check ran

  @Q39
  Scenario: [regression] --agent=claude is still an unknown option
    When the command runs with --agent=claude
    Then the exit code is 2, the output contains "Unknown option: --agent=claude" and no check ran

  @Q40
  Scenario Outline: a bad --format value is a usage error
    When the command runs with <argument>
    Then the exit code is 2, the output contains "--format must be one of text, json, agent" and no check ran
    Examples:
      | argument     |
      | --format=xml |
      | --format=    |
      | --format     |

  @Q40
  Scenario Outline: --format given twice is a usage error
    When the command runs with <arguments>
    Then the exit code is 2, the output contains "--format is given twice" and no check ran
    Examples:
      | arguments                   |
      | --format=json --format=agent  |
      | --format=agent --format=agent |

  @Q41
  Scenario Outline: the last line says how many findings remain and the command to run
    Given a project with <count> files that still import Effect
    When the command runs with <arguments>
    Then the exit code is 1 and the last line is <line>
    Examples:
      | count | arguments                              | line |
      | 11    | --format=agent                         | "1 more finding remains; fix this batch, commit, then run `better-effect check --format=agent` again." |
      | 12    | --strict --format=agent                | "2 more findings remain; fix this batch, commit, then run `better-effect check --strict --format=agent` again." |
      | 12    | --batch-size 3 --format=agent --strict | "9 more findings remain; fix this batch, commit, then run `better-effect check --strict --format=agent --batch-size 3` again." |

  @Q41
  Scenario Outline: a batch that holds every remaining finding asks for a confirming run
    Given a project with <count> files that still import Effect
    When `check --format=agent` runs
    Then the exit code is 1, <count> finding lines are printed and the last line is <line>
    Examples:
      | count | line |
      | 1     | "This batch holds the last finding; fix it, commit, then run `better-effect check --format=agent` again to confirm that none remain." |
      | 3     | "This batch holds the last 3 findings; fix them, commit, then run `better-effect check --format=agent` again to confirm that none remain." |
      | 10    | "This batch holds the last 10 findings; fix them, commit, then run `better-effect check --format=agent` again to confirm that none remain." |
