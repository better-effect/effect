@lint @EA-03
Feature: identifierMemberName reads only an identifier property
  As a rule author
  I want the name of a plain property read, private names left out
  So that a rule about public properties never matches a private one
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [IM-01] a plain and an optional member read give the property name
    Given the reads "a.b" and "a?.b"
    When identifierMemberName reads each
    Then both give "b"

  Scenario: [IM-02] computed, private and bare reads give undefined, while memberName still reads a private name (invalid)
    Given two computed reads, a private read and a bare identifier
    When identifierMemberName reads each
    Then each gives undefined
    And memberName gives the private name for the private read

  Scenario: [IM-03] values that are no node and a member record without a property give undefined (exceptional)
    Given undefined, null, a string and a member record without a property
    When identifierMemberName reads each
    Then each gives undefined
