Feature: core/unreachable
  As an application author
  I want one call that says "this branch cannot happen" and ends it as a defect
  So that a deliberate defect is visible in code, and the lint rule `no-throw-in-op` can send every other throw to `fail`

  Governing rules: DL-122 (`unreachable()` like Rust `panic!`), DV-03 (a deliberate defect is a defect, never a typed failure), DL-27 (`run` never rejects).

  @DL-122
  Scenario: the entry exports `unreachable`
    When the runtime names of the entry are read
    Then `unreachable` is a function
    And the entry has 26 runtime names, within the budget of 60

  @DL-122
  Scenario: calling it throws a plain Error with the fixed message
    When `unreachable()` is called
    Then it throws an `Error` whose message is `unreachable`
    And the thrown value is not a NamedError and has no extra fields

  @DL-122
  Scenario: the message argument is appended
    When `unreachable('state ' + x)` is called with the text `state 7`
    Then it throws an `Error` whose message is `unreachable: state 7`

  @DL-122 @DV-03
  Scenario: inside an op the throw is a defect
    Given an op `op('broken')(async () => unreachable('x'))`
    When it runs with `run`
    Then the outcome is `{ kind: 'defect' }` and its `defect` is the Error with message `unreachable: x`
    And `run` does not reject

  @DL-122
  Scenario: the return type is `never`
    Given `const f = (): never => unreachable()` and a switch whose default arm is `return unreachable(String(x))`
    Then both compile, and the switch keeps `x` narrowed to `never` in the default arm
