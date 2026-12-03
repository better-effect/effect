# core/airlock-no-retry-option

Source: T-1200a (D-H7-01), rewritten by #740 (owner decision Q89.3, DL-169): the option is retryOnError false. The compile-time scenarios live in test/typetest-airlock-no-retry.ts.
The classify of these scenarios, unless one says otherwise, makes an error that is flagged `transient` true, so only retryOnError false keeps it from being tried again.

```gherkin
@core @airlock @D-H7-01 @DL-169
Feature: core/airlock-no-retry-option
  As an author who migrates code that calls a library which throws untyped errors
  I want to write down, on the airlock itself, that it never retries
  so that the "no retry" choice is visible at the call site, also for failures that say they are transient.

  # ------------------------------------------------------------ valid

  @SP-12 @DL-56 @DV-14 @QS-34
  Scenario: [regression] an airlock written with retryOnError false makes exactly one call per run
    Given pg = airlock({ classify, retryOnError: false }) and a call spy that resolves 5
    When I run pg(call) once
    Then the outcome is { kind: 'ok', value: 5 }
    And the call spy was called exactly once

  @SP-12 @DL-56 @DV-14
  Scenario: [regression] a rejection with retryOnError false is classified once and is not tried again
    Given pg = airlock({ classify, retryOnError: false }) and a call spy that rejects with c
    When I run pg(call)
    Then the outcome is { kind: 'failure', error } where error is the classify result for c
    And the call spy was called exactly once and classify exactly once

  @QS-34 @CC-15
  Scenario: [regression] an airlock without retryOnError makes one call for a failure that carries no flag
    Given pg = airlock({ classify }) with a classify whose error carries no flag, and a call that rejects with c
    When I run pg(call)
    Then the outcome is that classified failure and the call ran once

  # ------------------------------------------------------------ the options type (compile time)

  @D-H7-01
  Scenario: the options type is built on a shared base that only holds classify
    Given AirlockBaseOptions<C> is exported as a type
    Then { classify } is assignable to AirlockBaseOptions<C>
    And AirlockOptions<C> is assignable to AirlockBaseOptions<C>
    And { classify, retryOnError: false } compiles

  @D-H7-01 @DL-169
  Scenario Outline: retry is not an option
    When I write airlock({ classify, retry: <value> })
    Then the compiler reports an error on that line

    Examples:
      | value        |
      | false        |
      | true         |
      | {}           |
      | { times: 3 } |
      | 'no'         |
      | 0            |

  # ------------------------------------------------------------ exceptional

  @SP-12 @DL-29
  Scenario: [regression] a classify that throws, with retryOnError false, ends the op as a defect
    Given pg = airlock({ classify, retryOnError: false }) where classify throws k, and a call that rejects
    When I run pg(call)
    Then the outcome is { kind: 'defect', defect: k } and the call ran once

  @SP-12 @DL-29 @DV-06
  Scenario: [regression] an abort while the call is pending, with retryOnError false, ends aborted with the reason
    Given pg = airlock({ classify, retryOnError: false }) and a call that rejects with its signal's reason once aborted
    When I abort the run while the call is pending
    Then the run ends aborted with the signal's reason
    And classify was not called

  @SP-12 @DL-29
  Scenario: [regression] a synchronous throw inside the call, with retryOnError false, is a classified failure
    Given pg = airlock({ classify, retryOnError: false }) and call = () => { throw c }
    When I run pg(call)
    Then the outcome is the classify result for c and the call ran once
```
