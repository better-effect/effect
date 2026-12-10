@lint @EA-03
Feature: isPlainPropertyKey tells the written key of an object property
  As a rule author
  I want to know that an identifier is only the key of a property
  So that a rewrite of a binding leaves keys alone
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [PK-01] the key of a plain, a shorthand and a pattern property is a plain key
    Given the key "k" in "({ k: 1 })", the key of "({ s })" and the key "p" in "const { p: q } = o", each with its parent
    When isPlainPropertyKey reads each
    Then each gives true

  Scenario: [PK-02] a computed key, a value, a member name and a class field key are not plain keys (invalid)
    Given "c" in "({ [c]: 2 })", the value "1" in "({ k: 1 })", "y" in "x.y" and the key of a class field, each with its parent
    When isPlainPropertyKey reads each
    Then each gives false

  Scenario: [PK-03] without a parent, or under a parent that does not hold the node as its key, the answer is false (exceptional)
    Given the key "k" with no parent, with an empty record as parent and with a property record whose key is another node
    When isPlainPropertyKey reads each
    Then each gives false
