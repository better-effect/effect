Feature: core/unwrap
  As an application author at an edge that has to throw (a query function, a platform handler, a test runner)
  I want one helper that turns a Result into its value or a throw
  So that the edge does not hand-write a switch over the four kinds

  Governing rules: DL-62 (one result type; `unwrap` for edges only, lint `unwrap-at-edges`), Q-P3-36 closed, DL-46 (`errors` list).
  Imports under test: unwrap, ok, err, run, op, NamedError, Result from the core package.
  Inside an op body `use` is the way to take a value; this unit only checks the helper itself.

  @DL-62
  Scenario: an ok result gives its value
    When I call unwrap(ok(42))
    Then it returns 42
    And unwrap(ok(payload)) returns the very same object as payload (Object.is)

  @DL-62
  Scenario: ok(undefined) gives undefined without throwing
    When I call unwrap(ok(undefined))
    Then it returns undefined

  @DL-62 @Q-P3-36
  Scenario: a failure that is an Error is thrown as it is
    Given a NamedError failure f = new NotFound({ id: '1' })
    When I call unwrap(err(f))
    Then it throws f itself (Object.is), not a copy and not a wrapper

  @DL-62 @Q-P3-36
  Scenario Outline: a failure that is not an Error is thrown as an Error whose cause is that value
    When I call unwrap(err(<value>))
    Then it throws an instance of Error
    And the thrown Error's cause is <value> (Object.is)

    Examples:
      | value             |
      | "text"            |
      | 0                 |
      | undefined         |
      | null              |
      | a plain object    |

  @DL-62
  Scenario Outline: a defect is thrown as the same object
    Given the result { kind: 'defect', defect: <value> }
    When I call unwrap on it
    Then it throws <value> itself (Object.is), never re-wrapped

    Examples:
      | value              |
      | new Error("boom")  |
      | "plain"            |

  @DL-62
  Scenario: an aborted result throws its reason
    Given the result { kind: 'aborted', reason: r } where r = new Error("stop")
    When I call unwrap on it
    Then it throws r itself (Object.is)

  @DL-62 @DL-46
  Scenario: the errors list is not attached to the thrown object
    Given a failure f = new Error("f") with errors ['lost'], a defect d = new Error("d") with errors ['lost'] and an aborted reason r = new Error("r") with errors ['lost']
    When each is unwrapped
    Then each throws its own object, and that object has no own key "errors", "suppressed" or "cause" added
    And the thrown objects are not modified (their own keys are the same before and after)

  @DL-62
  Scenario: unwrap at the edge of run
    Given an op that resolves 7 and an op that fails with a NamedError NotFound n
    When the edge awaits unwrap(await run(op))
    Then the first gives 7 and the second throws n itself

  @DL-62
  Scenario: unwrap takes a Result only
    Then passing a Promise of a result or an op to unwrap does not compile (type test)
    And the return type of unwrap on Result<number, string> is number
