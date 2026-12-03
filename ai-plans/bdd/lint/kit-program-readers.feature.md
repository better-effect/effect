@lint @EA-03
Feature: the program readers of the kit give scopes, import names and Effect bindings
  As a rule author
  I want one reader for each of these facts of a file
  So that no rule repeats the host casts
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [SO-01] scopeOf gives the scope that holds a node
    Given a function with a local constant that it uses
    When scopeOf reads the use
    Then the scope or one above it holds the constant

  Scenario: [SO-02] a node outside the function does not see its local names (invalid)
    Given the same file with a use outside the function
    When scopeOf reads that use
    Then neither the scope nor one above it holds the constant

  Scenario: [SO-03] a failing host lookup is not swallowed (exceptional)
    Given a context whose scope lookup throws
    When scopeOf reads a node
    Then the error reaches the caller

  Scenario: [IL-01] importedLocalNames lists the local names of default, aliased, namespace and type imports
    Given import declarations of those forms
    When importedLocalNames reads each
    Then it lists the local names in source order

  Scenario: [IL-02] another statement binds no imported name (invalid)
    Given a constant declaration and an export list
    When importedLocalNames reads each
    Then each gives an empty list

  Scenario: [IL-03] a missing or malformed declaration binds nothing (exceptional)
    Given undefined, a declaration without specifiers and specifiers that are null, empty or named by a number
    When importedLocalNames reads each
    Then each gives an empty list and nothing throws

  Scenario: [EB-01] effectBindingsOf gives the bindings of the Effect imports of a program
    Given a file with named and namespace imports of effect
    When effectBindingsOf reads its program
    Then it gives the same bindings as collectEffectBindings, one per local name

  Scenario: [EB-02] imports of other libraries give no binding (invalid)
    Given a file that imports only another library
    When effectBindingsOf reads its program
    Then the map is empty

  Scenario: [EB-03] a record that is no program is an error (exceptional)
    Given an empty record
    When effectBindingsOf reads it
    Then it throws a TypeError

Unit tests are generated from this BDD description.
