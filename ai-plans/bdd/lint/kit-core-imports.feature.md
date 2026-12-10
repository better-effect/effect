@lint @EA-03
Feature: createCoreImports tracks the core imports of the file being linted
  As a rule author
  I want one holder of the core names and namespaces of a file
  So that each rule asks the same questions in the same way
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [CI-01] a bare alias and a namespace member are named and resolve to their import
    Given a file that imports a core function under another name and the whole core module
    When the tracker has read it
    Then names lists the local name with its export
    And memberOf names both callees and isImported is true for both

  Scenario: [CI-02] another library, a shadowed name and another member are told apart (invalid)
    Given a file with a function of another library, parameters that shadow the core names and a plain core call
    When the tracker has read it
    Then the function of the other library is not named
    And a shadowed callee is still named by memberOf but isImported is false for it
    And isImported is false for a member the callee does not name

  Scenario: [CI-03] nothing is known before a file is read or after an empty one (exceptional)
    Given a tracker that has read nothing, and the values undefined and null as callees
    When it is asked, and asked again after it reads a program without a body
    Then every answer is undefined, false or empty and nothing throws

  Scenario: [CI-04] an airlock applied directly or named in the constants is a local airlock
    Given a core airlock applied directly and a call of a constant listed as an airlock
    When isLocalAirlock reads their callees
    Then both are true

  Scenario: [CI-05] other callees are no local airlock (invalid)
    Given a direct call of another factory, a name that is not listed and a member of an object
    When isLocalAirlock reads their callees
    Then each is false

  Scenario: [CI-06] a malformed callee is no local airlock (exceptional)
    Given an empty record and an identifier whose name is not a string
    When isLocalAirlock reads them
    Then each is false and nothing throws

Unit tests are generated from this BDD description.
