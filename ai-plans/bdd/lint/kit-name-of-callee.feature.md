@lint @EA-03
Feature: nameOfCallee gives the name a callee goes by
  As a rule author
  I want the name of a callee from one place
  So that a rule that holds a callee reads it as one that holds the call
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [NC-01] a plain call and a member call give the called name
    Given the callees of "f()" and "a.b()"
    When nameOfCallee reads each
    Then they give "f" and "b"

  Scenario: [NC-02] a computed member, a call result and a private method give undefined (invalid)
    Given the callees of a computed member call, of a call of a call result and of a private method call
    When nameOfCallee reads each
    Then each gives undefined

  Scenario: [NC-03] values that are no node give undefined, and parsed calls agree with calleeName (exceptional)
    Given undefined, null, a string and an empty record, and every call of a parsed file
    When nameOfCallee reads the values and the callee of each call
    Then the values give undefined
    And each callee gives what calleeName gives for its call
