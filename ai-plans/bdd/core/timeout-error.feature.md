Feature: core/timeout-error
  As an application author
  I want the failure that `timeout` produces to be named `TimeoutError` and to say how long it waited
  So that it reads like the platform's own timeout error, is told apart by `name` and is easy to match

  Governing rules: DL-114 (`Timeout` becomes `TimeoutError { ms }`), D-03 (the deadline failure is typed),
  S-core-20 (failures are told apart by `name`), DL-123 (the factory is `NamedError`; this feature does not depend
  on that rename, it reads the name only through the instance). Core keeps no alias under the old name: nothing is
  published.

  Scenario: core exports TimeoutError and no longer exports Timeout
    When I list the runtime exports of the core entry point
    Then the list holds "TimeoutError"
    And the list holds no "Timeout"

  Scenario: a TimeoutError names its duration
    When I build new TimeoutError({ ms: 1500 })
    Then it is an instance of Error and of TimeoutError
    And its name is "TimeoutError" and its ms is 1500
    And it has no _tag property

  Scenario: the default message states the duration
    When I build new TimeoutError({ ms: 1500 })
    Then its message is "timed out after 1500 ms"
    And its stack starts with "TimeoutError"

  Scenario: an own message wins over the default
    When I build new TimeoutError({ ms: 5, message: "gave up" })
    Then its message is "gave up" and its ms is 5

  Scenario: wire form
    Given t = new TimeoutError({ ms: 1500 })
    Then t.toJSON() deep-equals { name: "TimeoutError", ms: 1500 }
    And JSON.stringify(t) is '{"name":"TimeoutError","ms":1500}'

  Scenario: a deadline that passes first ends the op with a TimeoutError
    Given a slow op under timeout(op, 20) and a manual clock
    When the clock advances by 20 ms
    Then the outcome is a failure whose error is a TimeoutError with name "TimeoutError" and ms 20

  Scenario: the signal of the timed op is aborted with a TimeoutError
    Given a timed op that records the reason of its abort
    When the deadline passes
    Then the recorded reason is a TimeoutError whose ms is the configured limit

  Scenario: recover handles the failure by the new name
    Given recover(timeout(slow, 20), { TimeoutError: (e) => e.ms })
    When the clock advances by 20 ms
    Then the outcome is ok with value 20
