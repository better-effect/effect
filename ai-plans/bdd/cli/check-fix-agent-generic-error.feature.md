Feature: check --fix hands a bare Error to the agent with a same-file NamedError fix message (DL-354)
  As a user of `better-effect check --fix --agent=<agent>`
  I want the agent to get each `no-generic-error` finding with the fix text of the rule
  So that it picks a short error name and declares a `NamedError` class in the same file (owner decision Q36, DL-354)

  Background:
    Given a project in a temp directory under git, with a committed file `src/a.ts` that holds `throw new Error('not found');` on line 2
    And `check --fix --yes --agent=claude` runs with a scripted agent that records each request and replaces `src/a.ts`
    And `no-generic-error` has no fix and no suggestion, so step 1 leaves the finding

  @DL-354 @Q36
  Scenario: the agent input holds the finding and the same-file fix message
    When step 2 runs
    Then the agent gets one request
    And its batch has the line `src/a.ts:2: @better-effect/no-generic-error: ` followed by the message
    And the message says to declare `class X extends NamedError('X')<{ ... }> {}` in the same file, under a short name that says what went wrong

  @DL-354 @Q36
  Scenario: [regression] a bare Error that the agent replaces is committed as one batch
    When step 2 runs and the agent replaces the file
    Then the exit code is 0
    And the last commit message is "check --fix agent batch 1: 1 to 0 findings"

  @DL-354 @Q36
  Scenario: [regression] a bare Error in a test file is not handed to the agent
    Given the file is `src/a.spec.ts` and holds the same line
    When step 2 runs
    Then the agent gets no request
    And the exit code is 0
