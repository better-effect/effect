Feature: process-main recipe (airlocks/main.ts), generated for migrated programs that run as a long-lived process
  As a developer whose program was a long-running main
  I want a generated runMain that runs one op, stops it on SIGTERM or SIGINT and sets the exit code
  So that shutdown work is awaited and the process ends with a code that says what happened

  Background:
    Given a project in a temp directory
    And the template for airlocks/main.ts

  Scenario: [DL-55] an import of ./airlocks/main.ts with no file writes it from the template
    Given src/a.ts imports ../airlocks/main.ts and that file does not exist
    When generateModules runs
    Then airlocks/main.ts is written and listed as written
    And an existing airlocks/main.ts is left alone and listed as present

  Scenario: [MG-20] an ok op ends with exit code 0 and onShutdown runs once
    Given runMain over an op that succeeds and an onShutdown hook
    When it settles
    Then it resolves 0, sets process.exitCode to 0 and the hook ran once

  Scenario: [MG-20] a typed failure, a defect and an abort each get their own non-zero default code
    Given three ops: one fails, one throws, one is aborted by a signal
    When each is run with runMain
    Then the codes are 1, 2 and 130

  Scenario: [D-25] an exitCode option maps the result to the code
    Given exitCode returns 64 for a failure result
    When a failing op is run
    Then runMain resolves 64

  Scenario: [DL-55] SIGTERM aborts the op and awaits onShutdown before resolving
    Given a long op that stops on abort and an onShutdown that finishes after a delay
    When SIGTERM is emitted
    Then the op sees the abort, onShutdown completes first, and then runMain resolves
    And the signal listeners are removed afterwards

  Scenario: [DL-55] onShutdown that throws turns the result into a defect
    Given an ok op and an onShutdown that throws
    When it settles
    Then the code is the defect code

  Scenario: [DL-55] the template text names onShutdown and never onExit
    Given the template rendered in each import style
    Then the text contains onShutdown and does not contain onExit
