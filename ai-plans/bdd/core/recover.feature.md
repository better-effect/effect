# core/recover

Package `@better-effect/core`, unit `recover`: handle typed failures by their `name`; handled tags leave the failure union.

```gherkin
# Phase 3 sweep (T-608, DL-27, CF-04): `run` never rejects and resolves the Result: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }` (original thrown object), `{ kind: 'aborted', reason }`, each with optional `errors`. Shorthand `ok(v)` / `err(e)` in a Then line about a run or settle result means the kind forms; since DL-62 asResult / allSettled data use the same kind forms (only `ok` and `failure` there).
Feature: core/recover
  As a developer whose ops fail with tagged failures
  I want to handle some tags and leave the rest alone
  so that the type of the remaining failures shrinks and unhandled failures still reach the caller unchanged.

  # Local test fixtures (built inside the spec, not part of the package)
  #   class FailA extends NamedError('FailA')<{ n: number }> {}
  #   class FailB extends NamedError('FailB')<{ n: number }> {}
  #   class ParseError extends NamedError('ParseError')<{ input: string }> {}
  #   failing(e)      = op<{ errors: typeof e }>()(async ({ fail }) => fail(e))
  #   decodeLike(steps) = an op that runs a side-effecting step (pushes 'transform' to a log),
  #                       then fails with ParseError for an invalid input (or returns the input
  #                       when valid), and has a later step that pushes 'later' to the log
  #   Handlers are spies that record their arguments.

  # ------------------------------------------------------------------ valid

  @B-Effect-coreconc01-81 @upstream:Effect.test.ts:3825
  Scenario Outline: only the handler whose key equals the tag runs
    Given handlers `{ FailA: () => 1, FailB: () => 2 }` as spies
    And an op that fails with <failure>
    When `recover(source, handlers)` is run
    Then the result is `{ kind: 'ok', value: <value> }`
    And only the handler named <ran> was called, once, with the identical failure object

    Examples:
      | failure              | value | ran   |
      | new FailA({ n: 10 }) | 1     | FailA |
      | new FailB({ n: 20 }) | 2     | FailB |

  @B-Effect-coreconc01-81 @upstream:Effect.test.ts:3840
  Scenario: one function listed under several keys serves several tags
    Given a single function `describe` that returns 'seen ' + error.name
    And handlers `{ FailA: describe, FailB: describe }`
    When `recover` is run over an op failing with FailA and again over an op failing with FailB
    Then the results are `{ kind: 'ok', value: 'seen FailA' }` and `{ kind: 'ok', value: 'seen FailB' }`

  @B-Effect-coreconc01-81 @upstream:Effect.test.ts:3855
  Scenario: the rest is caught by orElse composed outside
    Given `orElse(recover(source, { FailA: () => 1 }), () => 3)` where the source fails with FailB
    When it is run
    Then the result is `{ kind: 'ok', value: 3 }`
    And for a source failing with FailA the result is `{ kind: 'ok', value: 1 }` and the fallback was not called

  @B-Effect-coreconc01-81
  Scenario: a successful op passes through and no handler runs
    Given an op that returns 'fine'
    When `recover(source, { FailA: spy })` is run
    Then the result is `{ kind: 'ok', value: 'fine' }` and the spy was never called

  @B-SchemaTransformation-schema03-02 @Q-API-core-01 @upstream:Schema.test.ts:8304
  Scenario: a handler may return an op and its deps join the result
    Given `lookupDefault`, an op needing `deps.defaults` (an object with `fallback: 'dflt'`) that returns `deps.defaults.fallback`
    And `decodeLike` failing with ParseError for the input 'bad'
    And `recover(decodeLike('bad'), { ParseError: () => lookupDefault })`
    When it is run with deps `{ defaults: { fallback: 'dflt' } }`
    Then the result is `{ kind: 'ok', value: 'dflt' }`
    And the handler's op saw the same signal and clock as the caller (same context)

  @B-SchemaTransformation-schema03-02 @upstream:Schema.test.ts:8304
  Scenario: valid input never touches the defaults
    Given the same recovered op and valid input 'good'
    When it is run with deps whose `defaults` getter records its reads
    Then the result is `{ kind: 'ok', value: 'good' }` and `defaults` was never read

  @B-SchemaTransformation-schema03-02 @upstream:Schema.test.ts:8324
  Scenario: omitting a dep the handler needs is a compile-time error
    Given the recovered op from the previous scenario
    When it is run with `{}` as deps
    Then the spec file contains a line marked `@ts-expect-error` because `defaults` is missing
    And the type of the recovered op requires `{ defaults: … }` (full fixture lives in the typetest unit)

  @B-SchemaTransformation-schema03-02 @upstream:Schema.test.ts:8324
  Scenario: a handler can provide the dep itself
    Given a handler `() => provide(lookupDefault, { defaults: { fallback: 'own' } })`
    When the recovered op is run with deps `{}` and invalid input
    Then the result is `{ kind: 'ok', value: 'own' }`
    And the type of the recovered op requires no deps

  @B-SchemaTransformation-schema03-01 @upstream:Schema.test.ts:8272
  Scenario: valid input never calls the handler
    Given `recover(decodeLike('good'), { ParseError: () => 'b' })`
    When it is run
    Then the result is `{ kind: 'ok', value: 'good' }` and the handler was not called

  @B-SchemaTransformation-schema03-01 @upstream:Schema.test.ts:8293
  Scenario: invalid input is replaced by the handler value, also when it is asynchronous
    Given `recover(decodeLike('bad'), { ParseError: async () => { await sleep(100); return 'b' } })` with the manual clock
    When it is run and the clock advances by 100 ms
    Then the result is `{ kind: 'ok', value: 'b' }`
    And before the advance the run was still pending

  @B-SchemaTransformation-schema03-01 @upstream:Schema.test.ts:8347
  Scenario: a handler that wants a new failure returns an op that fails (re-based)
    Given a local `class Forbidden extends NamedError('Forbidden')<{ detail: string }> {}`
    And a handler `(e) => failing(new Forbidden({ detail: 'my message' }))`
    When `recover(decodeLike('bad'), { ParseError: handler })` is run
    Then the result is an `err` whose error is a `Forbidden` with `name === 'Forbidden'` and `detail === 'my message'`, not a ParseError
    And the handler received the ParseError instance, so a handler may re-raise it (return an op failing with it) for some inputs and recover for others

  @B-Schema-schema01-03 @upstream:aot.ts:45-53 @upstream:aot-runner.ts:134-144
  Scenario: the handler runs once, after the transform side effect, and its value is the result
    Given `decodeLike('bad')` that logs 'transform' before failing
    And a handler that logs 'handler' and returns 'fallback'
    When `recover(decodeLike('bad'), { ParseError: handler })` is run
    Then the result is `{ kind: 'ok', value: 'fallback' }`
    And the log is ['transform', 'handler']

  @B-Schema-schema01-03 @upstream:aot.ts:45-53
  Scenario: valid input returns the transformed value and the handler never runs
    Given `decodeLike('good')` that logs 'transform' and returns 'GOOD'
    When `recover(decodeLike('good'), { ParseError: handler })` is run
    Then the result is `{ kind: 'ok', value: 'GOOD' }`, the log is ['transform'] and the handler was not called

  @B-SchemaTransformation-schema05-01 @upstream:SchemaCompilerRegression.test.ts:76
  Scenario: the recovered value is not pushed through the later steps
    Given `decodeLike('bad')` whose later step would log 'later' and upper-case its value
    And a handler that returns 'fallback'
    When `recover(decodeLike('bad'), { ParseError: handler })` is run
    Then the result is `{ kind: 'ok', value: 'fallback' }` exactly, not 'FALLBACK'
    And the log contains the first transform once, the handler once, and never 'later'

  @B-SchemaTransformation-schema05-01
  Scenario: valid input still runs every step and the handler never runs
    Given the same op with valid input 'good'
    When the recovered op is run
    Then the log contains the first transform and 'later', and the handler was not called

  # ------------------------------------------------------------------ data failure end to end

  @B-Effect-coreconc01-81 @Q-API-core-01
  Scenario: the value returned by a handler is used as is, a function is run as an op
    Given an op failing with FailA
    And a handler for FailA that returns an op returning 'from op'
    When `recover` is run
    Then the result is `{ kind: 'ok', value: 'from op' }`

  # ------------------------------------------------------------------ invalid: other failures pass through

  @B-Effect-coreconc01-81 @D-29
  Scenario Outline: a failure that no handler matches passes through unchanged
    Given handlers `{ FailA: spy }`
    And an op that fails with <failure>
    When `recover(source, handlers)` is run
    Then the result is `err` whose error is the identical value
    And the spy was never called

    Examples:
      | failure                              |
      | new FailB({ n: 1 })                  |
      | { code: 7 } (a plain object, no tag) |
      | 'plain string'                       |
      | null                                 |
      | undefined                            |
      | 42                                   |
      | { name: 123 } (tag not a string)     |
      | { _tag: 'FailA' } (the old discriminant) |

  @B-Effect-coreconc01-81 @D-29
  Scenario Outline: a tag equal to an inherited key is not a handler hit
    Given handlers `{ FailA: spy }`
    And an op that fails with the plain object `{ name: <tag> }`
    When `recover(source, handlers)` is run
    Then the result is `err` with the identical object and the spy was never called
    And no Object.prototype method such as `toString` or `constructor` was invoked as a handler

    Examples:
      | tag           |
      | 'toString'    |
      | 'constructor' |
      | 'hasOwnProperty' |
      | '__proto__'   |

  @B-Effect-coreconc01-81 @D-37
  Scenario: an unknown handler key is a compile error
    Given `recover(opFailingWithFailAOrFailB, { FailZ: () => 1 })`
    Then the spec carries a `@ts-expect-error` on that call (reported as a missing `unknownTag` argument)
    And a correct call with keys `FailA` and `FailB` compiles and leaves the failure type `never`
    And the full type fixture is owned by the typetest unit

  @B-Effect-coreconc01-81 @upstream:Data.test.ts:263
  Scenario: a tagged failure instance is handled by its class tag (row B-Data-coreother02-03 is owned by the outcome unit)
    Given `class NotFound extends NamedError('NotFound')<{ resource: string }> {}`
    And an op that calls `fail(new NotFound({ resource: '/test' }))`
    When `recover(source, { NotFound: (e) => 'caught: ' + e.resource })` is run
    Then the result is `{ kind: 'ok', value: 'caught: /test' }`
    And a handler registered only for a different tag leaves the failure untouched, the identical instance

  # ------------------------------------------------------------------ exceptional

  @B-Effect-coreconc01-59 @upstream:Effect.test.ts:2677
  Scenario: an aborted op runs no handler but its cleanup still runs
    Given an op whose body has a `try … finally` pushing 'cleanup' and awaits its signal
    And `recover(source, { FailA: spy })` run with a controller that is then aborted with reason 'stop'
    When the run is settled
    Then the outcome is `{ kind: 'aborted', reason: 'stop' }`
    And the spy was never called and the log is ['cleanup']

  @B-Effect-coreconc01-59 @upstream:Effect.test.ts:2677
  Scenario: orElse behaves the same for an aborted op
    Given the same aborting op wrapped by `orElse(source, spy)`
    When the run is settled
    Then the outcome is `{ kind: 'aborted', reason: 'stop' }`, the spy was never called and 'cleanup' ran once

  @B-Effect-coreconc01-59 @B-Effect-coreconc01-81
  Scenario: a `using` disposal also runs when the op is aborted under recover
    Given an op body that declares `await using res = …` which logs 'disposed' and then awaits its signal
    When it is wrapped with `recover(…, { FailA: spy })`, aborted and settled
    Then the outcome is aborted, 'disposed' was logged once and the spy was not called

  @B-Effect-coreconc01-81 @D-61
  Scenario: a defect passes through, no handler runs
    Given an op that throws the error X
    When `recover(source, { FailA: spy })` is settled
    Then the outcome is `{ kind: 'defect', defect: X }` with the identical instance and the spy never ran

  @B-Effect-coreconc01-81 @D-61
  Scenario: a throw inside a handler is a defect with that value
    Given an op failing with FailA and a handler that throws the error H
    When `recover` is settled
    Then the outcome is `{ kind: 'defect', defect: H }`

  @B-Effect-coreconc01-81
  Scenario: a rejection inside an asynchronous handler is a defect
    Given a handler for FailA that returns a promise rejected with the error H
    When `recover` is settled over an op failing with FailA
    Then the outcome is `{ kind: 'defect', defect: H }`

  @B-Effect-coreconc01-81 @B-SchemaTransformation-schema03-01
  Scenario: building a recovered op runs nothing, each run calls the handler at most once
    Given handler and source spies
    When `recover(source, handlers)` is built
    Then no spy was called
    When it is run twice with a source that fails with FailA both times
    Then the handler was called twice in total, once per run
```
