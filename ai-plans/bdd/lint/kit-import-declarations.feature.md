@lint @EA-03
Feature: importDeclarations lists the import declarations of a program
  As a rule author
  I want the imports of a file from one place
  So that every rule that reads imports walks the program the same way
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [ID-01] value, type, namespace and side-effect imports come back in source order
    Given a file with a default import, a type import, a namespace import, a side-effect import and a constant
    When importDeclarations reads its program
    Then it gives the four import declarations in source order

  Scenario: [ID-02] re-exports, dynamic imports and other statements are left out (invalid)
    Given a file with a re-export, a dynamic import and a constant, and a file without any import
    When importDeclarations reads each program
    Then each gives an empty list

  Scenario: [ID-03] a malformed program record gives no throw and no invented entry (exceptional)
    Given program records without a body, with a body that is no list, and with null and number entries beside one import declaration
    When importDeclarations reads each
    Then nothing throws, and only the import declaration is listed
