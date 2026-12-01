# Site-key guard (T-1293)

Spec: [site-key-guard.spec.ts](../../../packages/lint/test/site-key-guard.spec.ts)

```gherkin
Feature: Every fixable migrate report resolves to a MAPPING row (T-1293)
  As the upgrade report
  I want each automatic rewrite site of every migrate rule to carry a mapping key
  So that no applied rewrite is filed under the `unmapped` group

  Background:
    Given the shortest source text of every migrate message id, taken from the rule's own spec
    And the key lookup of the CLI codemod: the `Module.member` text where the rule reports, else MESSAGE_KEYS
    And a key counts only when it is the key of a MAPPING row

  Scenario: every fixable report resolves
    Given each source text linted with its migrate rule
    When a report carries a fix
    Then its site key resolves to a MAPPING row
    Unless the rule and message id sit on the dated KNOWN_GAPS list

  Scenario: the corpus covers every automatic message
    Given the migrate rows of the catalogue
    Then every message id that starts with `auto` has a source text in the corpus
    And every corpus entry names a catalogue message

  Scenario: a gap that is fixed leaves the list
    Given a KNOWN_GAPS entry
    When its reports now resolve
    Then the guard fails and asks for the entry to be removed

  Scenario: a gap names the task that fixes it
    Given a KNOWN_GAPS entry
    Then it names a task id and a catalogue message that reports with a fix

  Scenario: an unmapped site is not resolved
    Given a report on `Fx.mapError(x, f)` with no message key
    Then the lookup gives no key
    And a message key that names no MAPPING row gives no key either

  Scenario: a report without a fix is out of scope
    Given a fallback message that only reports
    Then the guard does not look at its key

```
