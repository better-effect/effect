# core/outcome

Package `@better-effect/core`, unit `outcome`: `settle`, `asResult`, the `Result` union, the lost-endings side channel, defect/failure/abort precedence, and the op boundary rules for cleanup that throws.

```gherkin
# Phase 3 sweep (T-608, DL-27, CF-04): `run` never rejects and resolves the Result: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }` (original thrown object), `{ kind: 'aborted', reason }`, each with optional `errors`. Shorthand `ok(v)` / `err(e)` in a Then line about a run or settle result means the kind forms; since DL-62 asResult / allSettled data use the same kind forms (only `ok` and `failure` there).
Feature: core/outcome
  As a developer who needs to see how an op ended
  I want one classified outcome for every run
  so that I can report, count, recover or pass it on without a defect or an abort ever being mistaken for a typed failure.

  # Local fixtures
  #   class NotFound extends NamedError('NotFound')<{ resource: string }> {}
  #   class ParseError extends NamedError('ParseError')<{ input: string }> {}
  #   decodeLike(validate) = an op that calls `validate(input)`; a validator that returns the text
  #                          is `ok`, one that returns null makes the op fail with a ParseError, a
  #                          validator that throws is a defect
  #   disposer(fn) = an object `{ [Symbol.asyncDispose]: fn }` used with `await using` inside bodies
  #   controller = the AbortController whose signal is passed in the run context
  #   "settle(o)" is run through `run(settle(o))` at the edge; `settle` itself is an op

  # ------------------------------------------------------------------ valid: classification

  @B-Cause-coreconc01-01 @upstream:Cause.test.ts:77-115
  Scenario: a returned value is the ok outcome
    Given an op that returns 42
    When it is settled
    Then the outcome equals `{ kind: 'ok', value: 42 }`
    And `Object.keys(outcome)` is exactly ['kind', 'value']

  @B-Cause-coreconc01-01 @upstream:Cause.test.ts:129-199
  Scenario Outline: a failure is reported with the identical failure value
    Given an op that ends with `fail(<failure>)`
    When it is settled
    Then the outcome has `kind: 'failure'` and its `error` is the identical value
    And `Object.keys(outcome)` is exactly ['kind', 'error'] (no `value`, `defect`, `reason`, and no `errors` key)

    Examples:
      | failure                              |
      | 'text'                               |
      | { code: 7 }                          |
      | new NotFound({ resource: '/a' })     |
      | undefined                            |
      | null                                 |
      | 0                                    |

  @B-Cause-coreconc01-01 @upstream:Cause.test.ts:259-296
  Scenario Outline: a thrown value is reported as the defect, never wrapped
    Given an op whose body throws <thrown> (before its first await)
    When it is settled
    Then the outcome has `kind: 'defect'` and its `defect` is the identical value
    And `Object.keys(outcome)` is exactly ['kind', 'defect']
    And for an Error instance the `stack` is untouched and the instance is not an `AggregateError` or wrapper

    Examples:
      | thrown                    |
      | new Error('x')            |
      | new TypeError('t')        |
      | 'a string'                |
      | { code: 1 }               |
      | undefined                 |
      | null                      |

  @B-Cause-coreconc01-01 @B-Cause-coreconc01-05 @upstream:Cause.test.ts:350-445
  Scenario: a throw after an await is also a defect with the same identity
    Given an op whose body awaits `sleep(1)` on a manual clock and then throws the error E
    When it is settled while the clock advances by 1 ms
    Then the outcome is `{ kind: 'defect', defect: E }`

  @B-Cause-coreconc01-01 @B-Effect-coreconc02-11 @upstream:Cause.test.ts:350-445 @upstream:Fiber.test.ts:294
  Scenario: an abort is reported as aborted with the signal's reason
    Given an op that waits on a gate and awaits `sleep(1000)` and a controller aborted with the object R
    When it is settled with that signal
    Then the outcome is `{ kind: 'aborted', reason: R }` with the identical object
    And `Object.keys(outcome)` is exactly ['kind', 'reason']

  @B-Cause-coreconc01-01 @B-Effect-coreconc02-11
  Scenario Outline: falsy abort reasons are kept as they are
    Given a controller aborted with <reason>
    When an op awaiting its signal is settled with it
    Then the outcome is `{ kind: 'aborted', reason: <reason> }`

    Examples:
      | reason |
      | 0      |
      | ''     |
      | null   |
      | false  |

  @B-Effect-coreconc02-11 @upstream:Fiber.test.ts:294
  Scenario: an abort without a reason reports the platform's AbortError
    Given a controller aborted with `controller.abort()`
    When an op awaiting its signal is settled with it
    Then the outcome kind is 'aborted'
    And its reason is a `DOMException` whose `name` is 'AbortError'
    And the reason is the same object as `controller.signal.reason`

  @B-Effect-coreconc02-11 @upstream:Fiber.test.ts:294
  Scenario: an abort with an Error shows the aborting call site
    Given an Error E created inside a function named `abortFromHere` that then calls `controller.abort(E)`
    When the op is settled
    Then `outcome.reason === E`
    And `outcome.reason.stack` contains 'abortFromHere'

  @B-Effect-coreconc02-07 @upstream:EffectEager.test.ts:512 @upstream:EffectEager.test.ts:537
  Scenario Outline: exactly one branch of a switch on kind runs
    Given an op that <source>
    And a caller that does `const o = await run(settle(op))` and records <branches> in a `switch (o.kind)` with a branch per kind
    When it runs
    Then exactly one branch ran: <branch>
    And the data seen was <data>
    And `o` is a non-null object

    Examples:
      | source                    | branch    | data            | branches |
      | returns 42                | 'ok'      | value 42        | log      |
      | fails with 'test error'   | 'failure' | error 'test error' | log   |
      | throws the Error E        | 'defect'  | the same E      | log      |

  @B-Effect-coreconc02-07 @upstream:EffectEager.test.ts:562 @upstream:EffectEager.test.ts:600
  Scenario: nothing runs before the op is executed and the follow-up runs once
    Given an op that sleeps 10 ms on a manual clock, then returns 42, and a follow-up counter
    And `const settled = settle(op)` has been built but not called
    Then the counter is 0 and the clock was not read
    When the settled op is run and the clock advances by 10 ms
    Then the follow-up step (a `map` of `(o) => o.kind === 'ok' ? o.value * 2 + 100 : 0`) ran once and produced 184

  @B-Effect-coreconc02-07 @upstream:EffectEager.test.ts:638 @upstream:EffectEager.test.ts:658
  Scenario: settle is always asynchronous and never rejects for defects or aborts
    Given an op that throws the error E and an op aborted via its signal
    When `settle(op)` is called
    Then the call returns a promise (not an already-settled value)
    And the promise resolves with an outcome of kind 'defect' or 'aborted'
    And it has no typed failure: its `run` result is never kind 'failure'

  # ------------------------------------------------------------------ recipes

  @B-Effect-coreconc01-76 @upstream:Effect.test.ts:3452
  Scenario: settle, report, pass on the failure unchanged
    Given the recipe body: `const o = await use(settle(sub)); log.push(o.kind); if (o.kind === 'failure') return fail(o.error); …`
    And `sub` fails with 'e1'
    When the recipe is run
    Then the log is ['failure'] and the result is `{ kind: 'failure', error: 'e1' }` with the identical failure value

  @B-Effect-coreconc01-76 @upstream:Effect.test.ts:3601
  Scenario: the same recipe passes a defect on by rethrowing it
    Given `sub` throws the error E and the recipe rethrows `o.defect` for kind 'defect'
    When it is settled
    Then the log is ['defect'] and the outcome is `{ kind: 'defect', defect: E }` with the identical instance

  @B-Effect-coreconc01-76 @upstream:Effect.test.ts:3618
  Scenario: the same recipe sees an abort and passes it on
    Given `sub` waits on its signal and a controller aborted with 'halt'
    And the recipe rethrows `signal.reason` for kind 'aborted'
    When it is settled with that signal
    Then the log is ['aborted'] and the outcome is `{ kind: 'aborted', reason: 'halt' }`

  @B-Effect-coreconc01-76
  Scenario: the same recipe passes an ok value on
    Given `sub` returns 7 and the recipe returns `o.value` for kind 'ok'
    When it is run
    Then the log is ['ok'] and the result is `{ kind: 'ok', value: 7 }`

  @B-Effect-coreconc01-87 @upstream:Effect.test.ts:4122 @upstream:Effect.test.ts:4127 @upstream:Effect.test.ts:4134
  Scenario: conditional recovery on a matching failure
    Given the recipe `const o = await use(settle(sub)); if (o.kind === 'failure' && o.error === 'e1') return 'recovered: ' + o.error; …passes everything else on`
    And `sub` fails with 'e1'
    When it is run
    Then the result is `{ kind: 'ok', value: 'recovered: e1' }`

  @B-Effect-coreconc01-87 @upstream:Effect.test.ts:4171 @upstream:Effect.test.ts:4180
  Scenario: conditional replacement with a new failure
    Given the same recipe but it ends `return fail('e2')` for a matching failure
    When it is run over a source failing with 'e1'
    Then the result is `{ kind: 'failure', error: 'e2' }`

  @B-Effect-coreconc01-87 @upstream:Effect.test.ts:4194 @upstream:Effect.test.ts:4207 @upstream:Effect.test.ts:4220
  Scenario: a tap-like step runs once and the failure passes on as e1
    Given the recipe that on a matching failure pushes 'tap' to a log and then returns `fail(o.error)`
    When it is run over a source failing with 'e1'
    Then the log is ['tap'] (once) and the result is `{ kind: 'failure', error: 'e1' }`

  @B-Effect-coreconc01-87 @upstream:Effect.test.ts:4233 @upstream:Effect.test.ts:4246 @upstream:Effect.test.ts:4260
  Scenario: a non-matching failure triggers nothing
    Given the recipe from the previous scenarios and a source failing with 'other'
    When it is run
    Then nothing was logged and the result is `{ kind: 'failure', error: 'other' }`

  @B-Effect-coreconc01-87 @upstream:Effect.test.ts:4273 @upstream:Effect.test.ts:4286 @upstream:Effect.test.ts:4299
  Scenario: on success no failure handler runs
    Given a source returning 42 and the failure-only recipe
    When it is run
    Then the result is `{ kind: 'ok', value: 42 }` and no handler ran

  @B-Effect-coreconc01-87 @upstream:Effect.test.ts:4313 @upstream:Effect.test.ts:4329 @upstream:Effect.test.ts:4342 @upstream:Effect.test.ts:4360
  Scenario Outline: an exit-style handler whose condition accepts success also runs for success
    Given the recipe `const o = await use(settle(sub)); log.push(o.kind === 'ok' ? 'success:' + o.value : 'other:' + o.kind); return rethrowOrReturn(o)`
    When `sub` <sub>
    Then the log is [<entry>]
    And the ending is passed on unchanged: <ending>

    Examples:
      | sub              | entry         | ending           |
      | returns 42       | 'success:42'  | { kind: 'ok', value: 42 }           |
      | fails with 'e1'  | 'other:failure' | { kind: 'failure', error: 'e1' }      |

  @B-Effect-coreconc01-80 @upstream:Effect.test.ts:3756
  Scenario: dropping the outcome swallows a defect
    Given a body `await use(settle(sub))` that ignores the outcome and then returns 'continued'
    And `sub` throws the error E
    When it is run
    Then the result is `{ kind: 'ok', value: 'continued' }`

  @B-Effect-coreconc01-80 @upstream:Effect.test.ts:3762 @upstream:Effect.test.ts:3768
  Scenario: dropping the outcome swallows an abort of the sub-op
    Given a body that runs `await use(settle(sub))` where `sub` is aborted by an abort of the run's own signal, then checks `signal.aborted` and returns it
    When it is run with a controller aborted while `sub` waits
    Then the result is `{ kind: 'ok', value: true }`: the body continued, and re-checking `signal.aborted` is how it notices

  @B-Effect-coreconc01-80 @upstream:Effect.test.ts:3774
  Scenario: dropping the outcome of a successful sub-op changes nothing
    Given a body that ignores the outcome of an op returning 1 and returns 'done'
    When it is run
    Then the result is `{ kind: 'ok', value: 'done' }`

  @B-Metric-coreother03-01 @Q-B-coreother03-02 @upstream:Metric.test.ts:939
  Scenario: counting outcomes by kind with one counter and an attribute
    Given a counter spy whose `add(n, attrs)` records `attrs.outcome`
    And the recipe `const o = await use(settle(sub)); counter.add(1, { outcome: o.kind }); pass o on unchanged`
    When it is run in turn on an op that returns 1, an op that fails with 1 and an op that throws 1
    Then the sum over all attributes after each run is 1, 2, 3
    And the sum over `outcome = 'failure'` is 0, 1, 1
    And the sum over `outcome = 'defect'` is 0, 0, 1
    And the callers saw `{ kind: 'ok', value: 1 }`, `{ kind: 'failure', error: 1 }` and `{ kind: 'defect', defect: 1 }` (the thrown number, same value)

  @B-Metric-coreother03-01 @Q-B-coreother03-02
  Scenario: an aborted op is counted as aborted and not as a failure
    Given the same recipe and an op aborted by its signal
    When it is run
    Then `outcome = 'aborted'` was counted once, `outcome = 'failure'` stays at its previous sum, and the abort reason is passed on

  # ------------------------------------------------------------------ asResult

  @B-SchemaParser-schema05-04 @D-02 @upstream:SchemaParser.test.ts:675
  Scenario: asResult turns a typed failure into a value
    Given an op that fails with 'bad'
    When `asResult(op)` is run
    Then the result is `{ kind: 'ok', value: { kind: 'failure', error: 'bad' } }`
    And in a body `const r = await use(asResult(sub)); if (r.kind !== 'ok') return fail(r.error)` the op ends `err('bad')` with the identical failure value

  @B-SchemaParser-schema05-04 @D-02
  Scenario: asResult of a success is the success data
    Given an op that returns 5
    When `asResult(op)` is run
    Then the result is `{ kind: 'ok', value: { kind: 'ok', value: 5 } }`

  @B-SchemaParser-schema05-03 @B-Effect-coreconc01-80 @D-02
  Scenario: asResult does not hide a defect or an abort
    Given an op throwing the error E and an op aborted by its signal with reason 'halt'
    When each is wrapped by `asResult` and settled
    Then the outcomes are `{ kind: 'defect', defect: E }` and `{ kind: 'aborted', reason: 'halt' }`

  # ------------------------------------------------------------------ schema-style failures

  @B-SchemaParser-schema05-04 @upstream:SchemaParser.test.ts:640
  Scenario: a rejected input is a failure tagged ParseError
    Given `decodeLike` over the input 'bad' where the validator rejects
    When it is settled
    Then the outcome kind is 'failure' and `outcome.error.name === 'ParseError'`
    And `outcome.error instanceof ParseError` is true

  @B-SchemaParser-schema05-04 @D-01 @DL-27 @upstream:SchemaParser.test.ts:675
  Scenario: run resolves a failure whose error is the very ParseError (re-based, DL-27: no OpFailure)
    Given the same rejected input
    When `run(decodeLike(…))` is awaited
    Then it resolves `{ kind: 'failure', error }` where `error` is the very same ParseError instance
    And nothing is thrown or wrapped; the message format for test assertions lives in `@better-effect/test` `expectOk` (T-715)

  @B-SchemaParser-schema05-04 @upstream:SchemaParser.test.ts:675
  Scenario: valid input gives the validator output through all three shapes
    Given `decodeLike` over valid input returning 'OK'
    When it is settled, run through `asResult`, and run directly
    Then the three give `{ kind: 'ok', value: 'OK' }`, `{ kind: 'ok', value: { kind: 'ok', value: 'OK' } }`, and `{ kind: 'ok', value: 'OK' }`
    And the "none of an option" shape is plain code: `r.kind === 'ok' ? r.value : undefined`

  @B-SchemaParser-schema05-03 @D-32 @upstream:SchemaParser.test.ts:46 @upstream:SchemaParser.test.ts:52 @upstream:SchemaParser.test.ts:62
  Scenario: a validator that throws is a defect with the identical thrown value
    Given `decodeLike` whose validator throws the error V
    When it is settled
    Then the outcome is `{ kind: 'defect', defect: V }`, never a failure and never ok
    And `run` resolves `{ kind: 'defect', defect: V }` with V itself (nothing is wrapped)

  @B-SchemaParser-schema05-03 @upstream:SchemaParser.test.ts:461 @upstream:SchemaParser.test.ts:473
  Scenario: building the decoding op does not throw, running it does
    Given the throwing validator
    When `decodeLike(validator)` and `decodeLike(validator)('input')` are built
    Then nothing throws and the validator was not called
    When the built op is run
    Then the validator was called exactly once (no second diagnostic pass) and the run ended as a defect

  @B-SchemaParser-schema05-03 @upstream:SchemaParser.test.ts:616 @upstream:SchemaParser.test.ts:650
  Scenario: a throw inside a union member stops later members
    Given a `firstOf([memberA, memberB])` op that tries members in order using `orElse`
    And memberA's validator throws V while memberB would return 'B'
    When it is settled
    Then the outcome is a defect with V and memberB's validator was never called

  @B-SchemaParser-schema05-03 @upstream:SchemaParser.test.ts:683 @upstream:SchemaParser.test.ts:705
  Scenario: a throw inside a nested element is a defect, a rejection inside it is a failure
    Given an op over the list ['ok1', 'boom', 'ok2'] where the element validator throws V for 'boom'
    When it is settled
    Then the outcome is `{ kind: 'defect', defect: V }`
    And with a validator that rejects 'boom' instead of throwing, the outcome is a ParseError failure

  @B-SchemaParser-schema05-03 @upstream:SchemaParser.test.ts:735 @upstream:SchemaParser.test.ts:748 @upstream:SchemaParser.test.ts:785
  Scenario: a throwing validator under asResult and a custom check
    Given a custom check function and a transform function that each throw V in separate runs
    When each decode is wrapped with `asResult` and run
    Then each run resolves `{ kind: 'defect', defect: V }` (asResult still reports the defect)

  @B-Data-coreother02-03 @upstream:Data.test.ts:232 @upstream:Data.test.ts:263
  Scenario: a tagged failure instance is reported as the failure and can be recovered
    Given an op that calls `fail(new NotFound({ resource: '/test' }))`
    When it is settled
    Then the outcome kind is 'failure' and its `error` is that same NotFound instance, with `name === 'NotFound'` and `resource === '/test'`
    And `recover(op, { NotFound: (e) => 'caught: ' + e.resource })` ends `{ kind: 'ok', value: 'caught: /test' }`
    And `recover(op, { Other: …})` (a handler for another tag declared in the failure union) leaves the failure untouched

  # ------------------------------------------------------------------ defects from user code

  @B-Cause-coreconc01-05 @upstream:Cause.test.ts:667
  Scenario: a defect thrown by an op body keeps its native stack
    Given a function named `explodeInBody` that throws `new Error('body')`
    When the op calling it is settled
    Then `outcome.error.stack` contains 'explodeInBody'

  @B-Cause-coreconc01-05 @DL-29 @upstream:Cause.test.ts:697
  Scenario: a defect thrown by an airlock classifier (re-stated: fromPromise is replaced by airlock)
    Given `airlock({ classify: function classifierThrows() { throw new Error('mapper') } })(() => Promise.reject('r'))`
    When it is settled
    Then the outcome is a defect with that same error and its `stack` contains 'classifierThrows'

  @B-Cause-coreconc01-05 @upstream:Cause.test.ts:704
  Scenario: a defect thrown by a map callback
    Given `map(opReturning(1), function explodeInMap() { throw new Error('map') })`
    When it is settled
    Then the defect is that same error and its `stack` contains 'explodeInMap'

  @B-Cause-coreconc01-05 @upstream:Cause.test.ts:710
  Scenario: a defect thrown by an orElse handler
    Given `orElse(failingOp, function explodeInHandler() { throw new Error('handler') })`
    When it is settled
    Then the defect is that same error and its `stack` contains 'explodeInHandler'
    And in none of the four cases is the defect an instance of a better-effect wrapper class

  # ------------------------------------------------------------------ exceptional: cleanup that throws

  @B-Effect-coreconc01-74 @upstream:Effect.test.ts:3405
  Scenario: a body that succeeds but whose finally throws is a defect, never ok
    Given an op whose body is `try { return 'value' } finally { throw cleanupError }`
    When it is settled
    Then the outcome is `{ kind: 'defect', defect: cleanupError }`
    And `errors` is absent from the outcome (not an empty list)

  @B-Effect-coreconc01-74 @upstream:Effect.test.ts:3431
  Scenario: a reporting step that throws after the body succeeded is a defect
    Given the recipe `const o = await use(settle(sub)); await report(o)` where `sub` returns 1 and `report` throws R
    When it is settled
    Then the outcome is `{ kind: 'defect', defect: R }`

  @B-Effect-coreconc01-74 @upstream:Effect.test.ts:3485
  Scenario: twenty thousand nested settle-and-rethrow layers finish
    Given 20 000 nested layers where each layer's body does `const o = await use(settle(inner)); if (o.kind === 'defect') throw o.defect; …` and the innermost throws the error LAST
    When the outermost op is settled
    Then the outcome is `{ kind: 'defect', defect: LAST }` with the identical instance
    And no stack overflow occurred

  @B-Effect-coreconc01-73 @D-04 @core-A14 @upstream:Effect.test.ts:3396
  Scenario: a typed failure followed by a throwing cleanup is a defect with the failure errors
    Given a body that declares `await using g = disposer(async () => { throw C })` and then returns `fail('e1')`
    When it is settled
    Then the outcome kind is 'defect' and its `defect` is C, the identical instance
    And `errors` is ['e1']
    And the defect is not a `SuppressedError` instance (the native wrapper is unwrapped)

  @B-Effect-coreconc01-73 @D-04 @core-A14 @upstream:Effect.test.ts:3411
  Scenario: a throwing reporter in a finally block after a typed failure
    Given a body `try { await use(sub) } finally { await report() }` where `sub` fails with 'e1' and `report` throws R
    When it is settled
    Then the outcome is a defect with R and `errors` is ['e1']

  @B-Effect-coreconc01-73 @D-04 @core-A14 @upstream:Effect.test.ts:3467
  Scenario: several throwing cleanups after a failure keep the first as the defect and the rest as errors in order
    Given a body that declares two disposers (declared first: throws C2, declared second: throws C1) and returns `fail('e1')`
    And disposers run in reverse declaration order
    When it is settled
    Then the outcome is a defect whose `defect` is C1 (the first cleanup error observed)
    And `errors` is ['e1', C2] in observation order

  @B-Effect-coreconc01-73 @B-Effect-coreconc02-09 @D-04 @D-61 @core-A14 @upstream:Effect.test.ts:3507
  Scenario: an abort followed by a throwing cleanup still runs the outer cleanup
    Given an outer op whose body has `try { await use(inner) } finally { log.push('outer') }`
    And `inner` waits on its signal and has a `finally` that throws C
    And a controller aborted with reason 'halt'
    When the outer op is settled with that signal
    Then the log is ['outer'] once
    And the outcome is `{ kind: 'defect', defect: C }` with `errors: ['halt']`

  @B-Effect-coreconc02-09 @D-61 @Q-B-coreconc02-02 @upstream:Fiber.test.ts:264
  Scenario: abort cleanup that throws an Error without cause gets the reason as its cause
    Given a child op awaiting its signal with a `finally` that throws `Error('boom')` (no `cause`)
    And a controller aborted with the Error R1
    When the child is settled
    Then the outcome is `{ kind: 'defect' }` with `defect.message === 'boom'`, `defect.cause === R1` and `errors` equal to [R1]
    And the defect is not swallowed by the abort (kind is not 'aborted')

  @B-Effect-coreconc02-09 @D-61 @Q-B-coreconc02-02
  Scenario Outline: the cause is only set when it is free and the thrown value is an Error
    Given abort cleanup that throws <thrown> and a controller aborted with the reason 'halt'
    When the op is settled
    Then the outcome is a defect with the identical thrown value and `errors` is ['halt']
    And the thrown value's `cause` is <cause>

    Examples:
      | thrown                                  | cause                                  |
      | new Error('a')                          | 'halt'                                 |
      | new Error('b', { cause: 'own' })        | 'own' (left untouched)                 |
      | 'plain string'                          | not applicable (no property is added)  |
      | { code: 3 }                             | absent (the object gains no cause)     |

  @B-Effect-coreconc01-73 @B-Effect-coreconc02-09 @core-A2 @Q-API-core-05
  Scenario: lost endings reach settle through the library side channel and never pollute the thrown value
    Given a throwing cleanup C (an Error) after a typed failure 'e1', wrapped in two extra `map` layers
    When the outermost op is settled
    Then `errors` is ['e1'] at the outermost settle
    And `Object.keys(C)` is unchanged (no enumerable property such as `errors` was added)
    And a defect X thrown by user code with no lost endings has no `errors` key on the outcome

  @B-Effect-coreconc01-73 @core-A2
  Scenario: a lost-ending record is used only for the very ending it was written for
    Given a body that catches a defect D1 (with recorded errors ['e1']) and throws a different error D2 on purpose
    When it is settled
    Then the outcome is a defect with D2 and `errors` is absent

  @D-04 @core-A15
  Scenario: a rejection counts as an abort only when it is the signal's reason
    Given a controller aborted with reason R and a body that catches the abort and throws a different Error O
    When it is settled
    Then the outcome is `{ kind: 'defect', defect: O }`
    And when the body rethrows `signal.reason` instead, the outcome is `{ kind: 'aborted', reason: R }`
    And when the body ignores the abort and returns 'late' without awaiting anything abort-aware, the outcome is `{ kind: 'ok', value: 'late' }`

  @D-04
  Scenario: precedence, a defect wins over a failure and a failure wins over an abort
    Given a body with a disposer that throws C while the body ends with `fail('e1')`: defect wins, `errors` is ['e1']
    And a body whose disposer calls nothing and that ends with `fail('e1')` after the run's signal was aborted with 'halt': the failure wins, `errors` is ['halt']
    When each is settled
    Then the outcomes match the two statements above, in that order of observation

  @D-04
  Scenario: errors is absent, not empty, when nothing was lost
    Given the four simple ops (returns 1, fails 'e', throws X, aborted by 'halt')
    When each is settled
    Then `'errors' in outcome` is false for all four
```
