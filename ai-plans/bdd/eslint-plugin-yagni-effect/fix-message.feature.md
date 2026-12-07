# Feature: Every rule message names a fix (BDD source of packages/lint/test/fix-message.spec.ts)

```gherkin
Feature: Every rule message names a fix (packages/lint, src/catalogue.ts)
  As an agent that reads lint findings and the maintainer who adds rules
  I want a check that every message of every rule carries a non-empty "Fix:" part
  So that no finding tells the reader what is wrong without saying what to type

  Task T-1142 (DL-49, lint plan 2.3 last bullets and 3.4 row 5; D-H7-07 drops the short prefix, so the finding id is
  better-effect/fix-message-missing). The check takes a plugin-like object and returns findings; it never throws for a bad message.

  @DL-49
  Scenario: the shipped plugin passes
    Given the plugin that the package exports
    When its messages are checked
    Then no finding is returned

  @DL-49
  Scenario: every catalogue row, built, backlog and borrowed, passes
    Given a plugin-like object whose rules carry the messages of every catalogue row as messagesOf builds them
    When its messages are checked
    Then no finding is returned

  @DL-49
  Scenario: a message without a Fix part is reported
    Given a rule whose message has only a description
    When its messages are checked
    Then one finding is returned with id better-effect/fix-message-missing
    And it names the rule, the message id and the message text

  @DL-49
  Scenario: a Fix part with nothing to do is reported
    Given messages whose text ends right after "Fix:", holds only blanks after it, or only punctuation after it
    When they are checked
    Then each one is reported

  @DL-49
  Scenario: the marker is case sensitive
    Given a message that says "fix:" in lower case and nothing else
    When it is checked
    Then it is reported

  @DL-49
  Scenario: findings follow rule order, then message order
    Given two rules where the first has one good and one bad message and the second has one bad message
    When they are checked
    Then the findings list the first rule bad message and then the second rule bad message, one finding per bad message

  @DL-49
  Scenario: exceptional shapes do not throw
    Given an empty set of rules, a rule without meta, a rule with meta but no messages, and a message value that is not text
    When they are checked
    Then an empty set, a rule without meta and a rule with no messages give no finding
    And the value that is not text is reported
```
