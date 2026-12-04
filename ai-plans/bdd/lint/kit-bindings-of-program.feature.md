@lint @EA-03 @Q18
Feature: kit bindings of a program
  bindingsOfProgram reads the Effect bindings of a program from the node that a Program visitor gets:
  the imported names and the unbound names of Effect modules.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [BP-01] imported and unbound Effect module names are bound, other unbound names are not (valid)
    Given a file that imports Effect from "effect" and reads the unbound names Data, Math and Foo
    When bindingsOfProgram reads its program node
    Then the bound names are exactly Effect and Data

  Scenario: [BP-02] an empty file has no binding (exceptional)
    Given an empty file
    When bindingsOfProgram reads its program node
    Then there is no bound name

  Scenario: [BP-03] a name that the file declares itself is not bound (invalid)
    Given a file that declares "const Data = 1" and reads Data
    When bindingsOfProgram reads its program node
    Then there is no bound name
