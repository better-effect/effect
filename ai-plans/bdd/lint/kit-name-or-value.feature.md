@lint @EA-03
Feature: nameOrValueOf reads a name, or the text of a string in a name position
  As a rule author
  I want one reader for a node in a name position
  So that imports with a plain name and with a quoted name read the same way
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [NV-01] an identifier, a string literal and a private identifier give their name or text
    Given an identifier, a string literal and a private identifier of parsed code
    When nameOrValueOf reads each
    Then it gives the name, the text and the name without "#"

  Scenario: [NV-02] other nodes and values that are no node give undefined (invalid)
    Given a number literal, a template literal, a call, undefined, null and a plain string
    When nameOrValueOf reads each
    Then each gives undefined

  Scenario: [NV-03] a record without a string name falls back to its string value, else undefined (exceptional)
    Given an empty record, and a record whose name is the number 5 and whose value is "x"
    When nameOrValueOf reads each
    Then they give undefined and "x"
