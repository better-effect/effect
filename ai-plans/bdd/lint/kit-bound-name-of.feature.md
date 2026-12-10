@lint @EA-03
Feature: boundNameOf gives the name a function is bound under
  As a rule author
  I want the name a function is declared or bound under
  So that a report can say which factory it means
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [BN-01] a declaration gives its own name, a function that initialises a variable gives the variable name
    Given "function d() {}", "const e = () => 1" and "const g = function h() {}"
    When boundNameOf reads each function
    Then they give "d", "e" and "g"

  Scenario: [BN-02] a function passed to a call, an object method and a nameless default export give undefined (invalid)
    Given "const i = wrap(() => 2)", "({ m() {} })" and "export default function () {}"
    When boundNameOf reads each function
    Then each gives undefined

  Scenario: [BN-03] a function record without a parent, or whose parent initialises something else, gives undefined (exceptional)
    Given an arrow record without a parent and one whose parent is a variable declarator with another initialiser
    When boundNameOf reads each
    Then each gives undefined
