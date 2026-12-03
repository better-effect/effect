@lint @EA-03
Feature: entityPath gives the dotted path of a chain of plain reads
  As a rule author
  I want the written path of a reference
  So that a codemod can name the thing it rewrites
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [EP-01] an identifier and a chain of plain reads give the dotted path
    Given the identifier "a", the read "a.b.c" and the member read of "a?.b"
    When entityPath reads each
    Then they give "a", "a.b.c" and "a.b"

  Scenario: [EP-02] a computed read, a private read and a chain on this or on a call give undefined (invalid)
    Given the reads "x['z']", "x[w]", "this.#p", "this.q" and "f().a"
    When entityPath reads each
    Then each gives undefined

  Scenario: [EP-03] values that are no node and an identifier whose name is no string give undefined (exceptional)
    Given undefined, null, a plain string and an identifier record whose name is the number 5
    When entityPath reads each
    Then each gives undefined
