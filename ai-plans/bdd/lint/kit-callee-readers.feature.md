@lint @EA-03
Feature: the callee readers of the kit answer one question each
  As a rule author
  I want one reader for the root of a chain, for a context member and for a dropped call
  So that the rules cannot drift apart
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [RI-01] the root identifier of a chain, a call and a name is found
    Given a chain of members and calls, a plain call and a plain name
    When rootIdentifier reads each
    Then it gives the identifier the chain starts with

  Scenario: [RI-02] a chain that starts with something else has no root identifier (invalid)
    Given chains that start with "this", a string and an array
    When rootIdentifier reads each
    Then each gives undefined

  Scenario: [RI-03] a missing or malformed node has no root identifier (exceptional)
    Given undefined, null, an empty record and a call without a callee
    When rootIdentifier reads each
    Then each gives undefined and nothing throws

  Scenario: [CM-01] a destructured binding and a plain member name the context member, a computed one only loosely
    Given a destructured access and a member access, with their binding, a plain member and a computed member
    When namesContextMember and isContextCallee read each callee
    Then both accept the binding and the plain member
    And only namesContextMember accepts the computed member

  Scenario: [CM-02] other names, objects and members do not name the context member (invalid)
    Given another binding, another member, another object, a member by a string key and a member read where a binding is expected
    When both readers read each callee
    Then each answer is false

  Scenario: [CM-03] a missing or malformed callee names nothing (exceptional)
    Given undefined, null, an empty record and a member record without object and property
    When both readers read each
    Then each answer is false and nothing throws

  Scenario: [CM-04] [regression] no-duration-string still reports a context member read by a variable
    Given an op body that calls the context member computed by a variable named sleep with a duration string
    When no-duration-string lints it
    Then it reports the duration string

  Scenario: [CM-05] [regression] no-nested-run still reports a namespace run when the namespace is redeclared
    Given an op body built with the bare op import that declares a local constant with the name of the core namespace and calls its run
    When no-nested-run lints it
    Then it reports the nested run

  Scenario: [DC-01] a statement drops a call, with or without "void"
    Given a call statement and a call statement behind "void"
    When droppedCallOf reads each
    Then it gives the expression of the statement and the call in it

  Scenario: [DC-02] other statements drop no call (invalid)
    Given a name, an assignment of a call, an awaited call and "void" of a name
    When droppedCallOf reads each
    Then each gives undefined

  Scenario: [DC-03] a malformed statement drops no call (exceptional)
    Given an empty record, a null expression and a "void" without an argument
    When droppedCallOf reads each
    Then each gives undefined and nothing throws

Unit tests are generated from this BDD description.
