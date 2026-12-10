@lint @EA-03
Feature: the merged kit readers keep their answers
  As a rule author
  I want the readers whose loops are merged to answer as before
  So that no lint report changes
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [SR-01] [regression] objectProperty, hasOpaqueKey and hasSpread on a literal and on malformed records
    Given an object literal with a key, a computed key and a spread, one with a plain key only, a record without properties and one with a null property
    When objectProperty, hasOpaqueKey and hasSpread read each
    Then the literals answer as written
    And the malformed records answer undefined and false without a throw

  Scenario: [SR-02] [regression] betterEffectNames and betterEffectNamespaces skip type-only, foreign and side-effect imports
    Given a file with type-only, foreign, side-effect, named and namespace imports from both "@better-effect/" and "@better-effect/kit/"
    When betterEffectNames and betterEffectNamespaces read it
    Then only the value names and the value namespaces of the better-effect packages are listed
    And a null specifier, a missing specifier list and a declaration without a source list nothing and throw nothing

  Scenario: [SR-03] [regression] memberName on a plain, a computed and a private member, and on null
    Given the reads "a.b", a computed read, a private read and null
    When memberName reads each
    Then they give "b", undefined, the private name and undefined
