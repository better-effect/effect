Feature: polish launchers (headless AI harness programs behind the PolishHarness port)
  As a developer who runs the upgrade polish loop
  I want the CLI to start my own AI program headless for one round
  So that I can pick claude-code, codex, cursor or gemini, or let the CLI pick one that is installed

  Background:
    Given a fake process port that records every command, its arguments and its folder
    And a fake file port whose files stand for programs found in the PATH folders
    And no real AI program is ever started and nothing uses the network

  @DL-31
  Scenario: claude-code runs headless with the prompt and may edit files
    Given a launcher for "claude-code"
    When it fixes a batch in the repository folder
    Then exactly one process ran: the program "claude" in the repository folder
    And its arguments hold the headless flag "-p", the permission mode "acceptEdits" and one prompt text

  @DL-31
  Scenario: codex runs its non-interactive command
    Given a launcher for "codex"
    When it fixes a batch in the repository folder
    Then exactly one process ran: the program "codex" in the repository folder
    And its first argument is "exec" and the last argument is the prompt text

  @DL-31
  Scenario: cursor runs the cursor-agent program headless
    Given a launcher for "cursor"
    When it fixes a batch in the repository folder
    Then exactly one process ran: the program "cursor-agent" in the repository folder
    And its arguments hold the headless flag "-p", the flag "--force" and the prompt text

  @DL-31
  Scenario: gemini runs headless with edits approved
    Given a launcher for "gemini"
    When it fixes a batch in the repository folder
    Then exactly one process ran: the program "gemini" in the repository folder
    And its arguments hold the headless flag "-p", "--approval-mode" followed by "auto_edit", and the prompt text

  @DL-31
  Scenario: the prompt carries the batch, the round and the fences
    Given a launcher for any harness
    When it fixes the batch "src/a.ts:1 some finding" in round 3
    Then the prompt text contains the batch text and the round number 3
    And it tells the harness not to weaken, skip or delete tests and not to edit the report folder

  @DL-31
  Scenario: each launcher reports its name and a stable prompt identity
    Given launchers for all four harnesses
    Then each launcher name is its harness name
    And the prompt file is the same text for all of them
    And the prompt hash is 64 hex characters and equal for two launchers of the same harness

  @DL-31
  Scenario: the version is the trimmed output of the version flag
    Given a launcher for "gemini" and a process that answers "0.9.1\n" to "--version"
    When the version is asked
    Then it resolves with "0.9.1"
    And the process ran was the program "gemini" with the single argument "--version"

  @DL-31 @DL-49
  Scenario: a non-zero exit makes the round fail with the error text
    Given a launcher whose process exits with code 2 and the error text "no credit"
    When it fixes a batch
    Then it rejects with an error that holds the program name, the code 2 and "no credit"

  @DL-31
  Scenario: a missing program makes the round fail instead of crashing the loop
    Given a launcher whose process port rejects because the program does not exist
    When it fixes a batch
    Then it rejects with an error

  @DL-31
  Scenario: a failing version command rejects the version
    Given a launcher whose version command exits with code 1
    When the version is asked
    Then it rejects with an error

  @DL-31
  Scenario: auto detection picks the only program that is installed
    Given the PATH has two folders and only the "gemini" program is in the second one
    When detection runs
    Then it answers "gemini"

  @DL-31
  Scenario: auto detection follows a fixed order
    Given all four programs are installed
    Then detection answers "claude-code"
    And when "claude" is missing it answers "codex"
    And when "codex" is also missing it answers "cursor"
    And when "cursor-agent" is also missing it answers "gemini"

  @DL-31
  Scenario: detection finds nothing
    Given no program is in any PATH folder, or the PATH is empty, or the PATH is not set
    When detection runs
    Then it answers nothing

  @DL-31
  Scenario: detection never starts a process
    Given all four programs are installed
    When detection runs
    Then the process port saw no command

  @DL-31
  Scenario: choice "auto" gives the detected launcher
    Given only "codex" is installed
    When the choice "auto" is resolved
    Then the launcher is for "codex" and there is no report line

  @DL-31
  Scenario: choice "auto" with nothing installed falls back to off with a report line
    Given no program is installed
    When the choice "auto" is resolved
    Then there is no launcher
    And the report line says that no AI harness was found and the polish loop is off

  @DL-31
  Scenario: an explicit harness that is installed gives its launcher
    Given "cursor-agent" and "codex" are installed
    When the choice "codex" is resolved
    Then the launcher is for "codex"

  @DL-31
  Scenario: an explicit harness that is not installed falls back to off with a report line
    Given only "claude" is installed
    When the choice "gemini" is resolved
    Then there is no launcher
    And the report line names "gemini" and says the polish loop is off

  @DL-31
  Scenario: choice "off" does nothing
    When the choice "off" is resolved
    Then there is no launcher and no report line
    And no PATH folder was looked at and no process ran
