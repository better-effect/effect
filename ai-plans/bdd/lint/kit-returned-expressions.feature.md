@lint @EA-03 @Q18
Feature: kit returned expressions
  returnedExpressions lists what a function itself returns, in source order.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [RX-01] an expression body is what the function returns, also when it is itself a function (valid)
    Given the arrows "() => 1" and "() => () => 2"
    When returnedExpressions reads each of them
    Then it gives "1" and "() => 2"

  Scenario: [RX-02] the returns inside statements come in source order and a bare return adds nothing (valid)
    Given a function with returns inside if, for, switch, try and finally, and one bare "return;"
    When returnedExpressions reads it
    Then it gives the returned expressions in source order
    And the bare return adds nothing

  Scenario: [RX-03] the returns of nested functions are skipped (invalid)
    Given a function with returns in a nested arrow, a function expression, a function declaration and one of its own
    When returnedExpressions reads it
    Then it gives only its own returned expression

  Scenario: [RX-04] a function without a return and records without a body give nothing (exceptional)
    Given an empty function, the record {} and the record { body: null }
    When returnedExpressions reads each of them
    Then each gives an empty list
