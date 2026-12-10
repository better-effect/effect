@lint @EA-03
Feature: isMemberPropertyName tells the property name of a member read
  As a rule author
  I want to know that an identifier only names a member
  So that a rewrite of a binding leaves member names alone
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [MP-01] the property of a plain, an optional and a private member read is a member name
    Given "y" in "x.y", "b" in "a?.b" and "#p" in "this.#p", each with its parent
    When isMemberPropertyName reads each
    Then each gives true

  Scenario: [MP-02] the object, a computed property and a property key are not member names (invalid)
    Given "x" in "x.y", "w" in "x[w]", the literal in "x['z']" and the key "k" in "({ k: 1 })", each with its parent
    When isMemberPropertyName reads each
    Then each gives false

  Scenario: [MP-03] without a parent, or under a parent that does not hold the node as its property, the answer is false (exceptional)
    Given the name "y" with no parent, with an empty record as parent and with a member record whose property is another node
    When isMemberPropertyName reads each
    Then each gives false
