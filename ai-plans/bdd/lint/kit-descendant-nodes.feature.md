@lint @EA-03
Feature: descendantNodes lists every node below a root
  As a rule author
  I want every node below a root in one list
  So that each search of a subtree walks it the same way
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [DN-01] every node below the root comes back once, without the root
    Given a parsed file with nested functions
    When descendantNodes reads its program
    Then the result holds each node below the program once, and not the program

  Scenario: [DN-02] a leaf and a record without child nodes give an empty list (invalid)
    Given an identifier node, an empty record and a record whose value holds no node
    When descendantNodes reads each
    Then each gives an empty list

  Scenario: [DN-03] parent links are not followed, and a very deep tree needs no recursion (exceptional)
    Given an inner node with parent links, and a root above a chain of 50000 records, each with a type and a child
    When descendantNodes reads each
    Then the inner node gives neither its parent nor its siblings
    And the root of the chain gives 50000 nodes without a throw

  Scenario: [DN-04] [regression] descendantsOf returns the same nodes ordered by start offset
    Given a parsed file with nested functions
    When descendantsOf of the service migration reads its program
    Then the result holds each node below the program once
    And the start offsets never decrease
