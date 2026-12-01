```gherkin
@core @airlock @D-H7-01
Feature: core/airlock-no-retry-option
  As an author who migrates code that calls a library which throws untyped errors
  I want to write down, on the airlock itself, that it never retries
  so that the "no retry" choice is visible at the call site and no hidden default is implied.

  # ------------------------------------------------------------ valid

  @SP-12 @DL-56 @DV-14 @QS-34
  Scenario: an airlock written with retry: false makes exactly one call per run
    Given pg = airlock({ classify, retry: false }) and a call spy that resolves 5
    When I run pg(call) once
    Then the outcome is { kind: 'ok', value: 5 }
    And the call spy was called exactly once

  @SP-12 @DL-56 @DV-14
  Scenario: a rejection with retry: false is classified once and is not retried
    Given pg = airlock({ classify, retry: false }) and a call spy that rejects with c
    When I run pg(call)
    Then the outcome is { kind: 'failure', error } where error is the classify result for c
    And the call spy was called exactly once and classify exactly once

  @QS-34 @CC-15
  Scenario: an airlock without the retry field behaves as before
    Given pg = airlock({ classify }) and a call that rejects with c
    When I run pg(call)
    Then the outcome is the same classified failure and the call ran once

  @D-H7-01
  Scenario: the options type is built on a shared base that only holds classify
    Given AirlockBaseOptions<C> is exported as a type
    Then { classify } is assignable to AirlockBaseOptions<C>
    And AirlockOptions<C> is assignable to AirlockBaseOptions<C>
    And the retry field of AirlockOptions<C> has the type false or undefined

  # ------------------------------------------------------------ invalid (compile errors)

  @D-H7-01 @QS-34
  Scenario Outline: any retry value other than false is rejected by the type checker
    When I write airlock({ classify, retry: <value> })
    Then the compiler reports an error on that line

    Examples:
      | value                |
      | true                 |
      | {}                   |
      | { times: 3 }         |
      | 'no'                 |
      | 0                    |

  # ------------------------------------------------------------ exceptional

  @SP-12 @DL-29
  Scenario: a classify that throws, with retry: false, ends the op as a defect
    Given pg = airlock({ classify, retry: false }) where classify throws k, and a call that rejects
    When I run pg(call)
    Then the outcome is { kind: 'defect', defect: k } and the call ran once

  @SP-12 @DL-29 @DV-06
  Scenario: an abort while the call is pending, with retry: false, rejects with the abort reason
    Given pg = airlock({ classify, retry: false }) and a call that rejects with its signal's reason once aborted
    When I abort the run while the call is pending
    Then the run ends aborted with the signal's reason
    And classify was not called

  @SP-12 @DL-29
  Scenario: a synchronous throw inside the call, with retry: false, is a classified failure
    Given pg = airlock({ classify, retry: false }) and call = () => { throw c }
    When I run pg(call)
    Then the outcome is the classify result for c and the call ran once
```
