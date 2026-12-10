@lint @EA-03
Feature: paramsText copies the parameter list of a function
  As a codemod author
  I want the parameters of a function as they are written
  So that a rewritten function keeps its signature
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [PT-01] the source from the first parameter to the last comes back, in parentheses
    Given an arrow with a typed, a destructured and a rest parameter, the arrow "x => x", and an arrow with
    block comments before its first parameter, between its two parameters and after the trailing comma
    When paramsText reads each
    Then the first gives its three parameters as written, in parentheses
    And the second gives "(x)"
    And the third gives its two parameters with only the comment between them, in parentheses

  Scenario: [PT-02] a function without parameters gives empty parentheses (invalid)
    Given the declaration "function none() {}"
    When paramsText reads it
    Then it gives "()"

  Scenario: [PT-03] a record without a parameter list throws a TypeError (exceptional)
    Given an empty record
    When paramsText reads it
    Then it throws a TypeError
