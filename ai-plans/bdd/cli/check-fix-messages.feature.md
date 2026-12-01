Feature: check reports rule messages that have no "Fix:" part (repo-level step)
  As a maintainer of the lint rules and an agent that reads check output
  I want `better-effect check` to run the fix-message check on the rule catalogue
  So that no rule ships a message that says what is wrong but not what to type (DL-49)

  Background:
    Given a project in a temp directory with real files and a clean migrated source
    And the check runs the lint package's `checkFixMessages` on the plugin; a test may hand in a synthetic plugin
    And a finding has the rule `better-effect/fix-message-missing`, names the rule it is about as its file and its message names the message id

  @DL-49 @T-1291
  Scenario: the shipped plugin has a fix in every message
    When check runs with the real plugin
    Then there is no `better-effect/fix-message-missing` finding

  @DL-49 @T-1291
  Scenario: a message without a "Fix:" part is a finding
    Given a plugin with rule `demo` whose message `bad` reads "Something is wrong"
    When check runs
    Then there is one finding `better-effect/fix-message-missing` on `demo` that names `bad` and the text
    And the exit code is 1

  @DL-49 @T-1291
  Scenario: a message whose "Fix:" part is empty is a finding
    Given a plugin with rule `demo` whose message `bad` reads "Wrong. Fix:  "
    When check runs
    Then there is one `better-effect/fix-message-missing` finding on `demo`

  @DL-49 @T-1291
  Scenario: the finding is an error also in the default mode and in strict mode
    Given the plugin with the bad message
    When check runs with and without strict
    Then the finding is in `findings` both times and not in `warnings`

  @DL-49 @T-1291
  Scenario: a plugin whose messages all have a fix adds nothing
    Given a plugin with rule `demo` whose message reads "Wrong. Fix: use the other call"
    When check runs
    Then there is no `better-effect/fix-message-missing` finding and the exit code is 0

  @DL-49 @T-1291
  Scenario: a rule without messages is skipped and a non-text message is reported
    Given a plugin with a rule that has no meta, and a rule whose message is the number 42
    When check runs
    Then only the number message is reported, with its text as "42"
