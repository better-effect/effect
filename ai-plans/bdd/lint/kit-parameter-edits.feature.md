@lint @EA-03
Feature: parameter edits are written once
  As a rule author
  I want one fix that adds a name to a destructured parameter
  So that rules that add a context member or the signal write the same text
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [PE-01] a name is added to an empty pattern, after the last property and before a rest element
    Given an empty pattern, a pattern with two properties and a pattern that ends in a rest element
    When the fix of addToObjectPattern is applied to each
    Then the texts are "{ x }", "{ a, b, x }" and "{ a, x, ...rest }"

  Scenario: [PE-02] a record without a list of properties is written as an empty pattern (invalid)
    Given a pattern record without properties and one whose properties are not a list
    When the fix of addToObjectPattern is applied to each
    Then each range is replaced by "{ x }"

  Scenario: [PE-03] a failing fixer is not swallowed (exceptional)
    Given a fixer whose replacement throws
    When addToObjectPattern uses it
    Then the error reaches the caller

  Scenario: [PE-04] [regression] a function without parameters gets the signal into its parentheses
    Given an op body and an airlock callback, both without parameters
    When signalPlace reads each and its edits are applied
    Then the op body gets "({ signal })" and the callback gets "(signal)"
    And each place says that it adds the name "signal"

  Scenario: [PE-05] [regression] a parameter shape the rule does not edit has no signal place (invalid)
    Given an op body with an array pattern as parameter and an airlock callback with an object pattern
    When signalPlace reads each
    Then each gives undefined

  Scenario: [PE-06] [regression] a function record without a body has no signal place (exceptional)
    Given a function record with no parameters and no body
    When signalPlace reads it
    Then it gives undefined and nothing throws

Unit tests are generated from this BDD description.
