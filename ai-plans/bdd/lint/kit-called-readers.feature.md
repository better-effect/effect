@lint @EA-03 @Q18
Feature: kit readers of calls
  The readers of a call answer undefined for anything that is not the shape they name.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [CR-01] calleeOfCall gives the callee of a call only (valid, invalid, exceptional)
    Given the call nodes of "f(1)" and "a.b()", the node of "new A(1)", null and the record { type: "CallExpression" }
    When calleeOfCall reads each of them
    Then the two calls give the nodes of "f" and "a.b"
    And the other three give undefined

  Scenario: [CR-02] soleArgument gives the argument of a call that has exactly one (valid, invalid, exceptional)
    Given the calls "f(x)", "f(...x)", "f()" and "f(x, y)" and the records {} and { arguments: [null] }
    When soleArgument reads each of them
    Then the first two give the argument nodes "x" and "...x"
    And the other four give undefined

  Scenario: [CR-03] calledEffectMember names the Effect member that a call calls (valid, invalid, exceptional)
    Given "Effect.succeed(1)" with Effect imported from "effect" and "succeed(1)" with succeed imported from "effect/Effect"
    And "Layer.succeed(1)", "Effect.succeed(1)(2)", the member read "Effect.succeed" without a call and null
    When calledEffectMember reads each of them with the bindings of its file
    Then the first two give "succeed"
    And the other four give undefined
