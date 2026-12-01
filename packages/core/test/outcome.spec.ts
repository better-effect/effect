/*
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

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { asResult, settle } from '../src/outcome.ts';
import { recover } from '../src/recover.ts';
import { run } from '../src/run.ts';
import { airlock } from '../src/airlock.ts';
import { NamedError } from '../src/named-error.ts';
import { map, orElse } from '../src/transform.ts';
import type { Result } from '../src/result.ts';
import type { Op, OpContext, RunContext, SleepOptions } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { manualClock } from './support/manual-clock.ts';

// ---------------------------------------------------------------- fixtures

class NotFound extends NamedError('NotFound')<{ resource: string }> {}
class Other extends NamedError('Other')<{ n: number }> {}
class ParseError extends NamedError('ParseError')<{ input: string }> {}

// ---------------------------------------------------------------- local helpers

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** Throws from a call so a finally block can end with a throw without a throw statement. */
function throwNow(thrown: unknown): never {
  throw thrown;
}

function rejecting(reason: unknown): Promise<never> {
  const pending = deferred<never>();
  pending.reject(reason);
  return pending.promise;
}

/** Marks a promise as handled so an early rejection (a stub) fails the test at its own await instead. */
function early<T>(pending: Promise<T>): Promise<T> {
  void pending.catch(() => undefined);
  return pending;
}

/** The real settle through the edge; async so a throwing stub becomes a rejection of the test's await. */
async function settled<A, E>(target: Op<A, E>, ctx?: RunContext): Promise<Result<A, E>> {
  const outcome = await run(settle(target), {}, ctx);
  if (outcome.kind !== 'ok') {
    throw new Error(`settle itself ended ${outcome.kind}`);
  }
  return outcome.value;
}

/** Runs settle, then aborts the controller once the op is waiting; resolves with the outcome. */
async function settleThenAbort<A, E>(
  target: Op<A, E>,
  controller: AbortController,
  abort: () => void,
  extra?: RunContext,
): Promise<Result<A, E>> {
  const pending = early(settled(target, { ...extra, signal: controller.signal }));
  await flush();
  abort();
  return pending;
}

function settleAborted<A, E>(
  target: Op<A, E>,
  reason: unknown,
  extra?: RunContext,
): Promise<Result<A, E>> {
  const controller = new AbortController();
  return settleThenAbort(
    target,
    controller,
    () => {
      controller.abort(reason);
    },
    extra,
  );
}

function returning<A>(value: A): Op<A> {
  return op('outcome-554')(() => Promise.resolve(value));
}

function failing<E>(error: E): Op<never, E> {
  return op<{ errors: E }>('outcome-558')((ctx) => ctx.fail(error));
}

function throwing(thrown: unknown): Op<never> {
  return op('outcome-562')<never>(() => {
    throw thrown;
  });
}

/** Rejects with the signal's reason as soon as it fires (an abort-aware wait). */
function untilAborted(signal: AbortSignal): Promise<never> {
  const waiting = deferred<never>();
  if (signal.aborted) {
    waiting.reject(signal.reason);
  } else {
    signal.addEventListener(
      'abort',
      () => {
        waiting.reject(signal.reason);
      },
      { once: true },
    );
  }
  return waiting.promise;
}

function abortAware(): Op<never> {
  return op('outcome-585')<never>((ctx) => untilAborted(ctx.signal));
}

function disposer(fn: () => Promise<void>): AsyncDisposable & { touch(): void } {
  return { [Symbol.asyncDispose]: fn, touch: () => undefined };
}

/** Counts calls and remembers the arguments of each call. */
function spy<Args extends unknown[], Out>(impl: (...args: Args) => Out) {
  const calls: Args[] = [];
  const fn = (...args: Args): Out => {
    calls.push(args);
    return impl(...args);
  };
  return { fn, calls };
}

function keysOf(value: unknown): string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value) : [];
}

function suppressedOf(outcome: Result<unknown, unknown>): readonly unknown[] | undefined {
  return 'errors' in outcome ? outcome.errors : undefined;
}

function failureOf(outcome: Result<unknown, unknown>): unknown {
  if (outcome.kind !== 'failure') {
    throw new Error(`expected a failure outcome, got ${outcome.kind}`);
  }
  return outcome.error;
}

function defectOf(outcome: Result<unknown, unknown>): unknown {
  if (outcome.kind !== 'defect') {
    throw new Error(`expected a defect outcome, got ${outcome.kind}`);
  }
  return outcome.defect;
}

function reasonOf(outcome: Result<unknown, unknown>): unknown {
  if (outcome.kind !== 'aborted') {
    throw new Error(`expected an aborted outcome, got ${outcome.kind}`);
  }
  return outcome.reason;
}

/** Passes an outcome on unchanged: value, failure, rethrown defect, rethrown abort reason. */
function passOn(outcome: Result<unknown, string>, ctx: OpContext<string, object>): unknown {
  switch (outcome.kind) {
    case 'ok':
      return outcome.value;
    case 'failure':
      return ctx.fail(outcome.error);
    case 'defect':
      throw outcome.defect;
    case 'aborted':
      throw outcome.reason;
  }
}

/** The recipe body: settle the sub-op, log the kind, pass the ending on. */
function logging(sub: Op<unknown, string>, log: string[]): Op<unknown, string> {
  return op<{ errors: string }>('outcome-647')(async (ctx) => {
    const outcome = await ctx.use(settle(sub));
    log.push(outcome.kind);
    return passOn(outcome, ctx);
  });
}

/** Handles only the failure 'e1': runs `onMatch`; everything else is passed on. */
function onlyFailureE1(
  sub: Op<unknown, string>,
  onMatch: (error: string, ctx: OpContext<string, object>) => unknown,
): Op<unknown, string> {
  return op<{ errors: string }>('outcome-659')(async (ctx) => {
    const outcome = await ctx.use(settle(sub));
    if (outcome.kind === 'failure' && outcome.error === 'e1') {
      return onMatch(outcome.error, ctx);
    }
    return passOn(outcome, ctx);
  });
}

/** A decode-like op: validator text is ok, null is a ParseError failure, a throw is a defect. */
function decodeLike(
  validate: (input: string) => string | null,
): (input: string) => Op<string, ParseError> {
  return (input) =>
    op<{ errors: ParseError }>('outcome-673')((ctx) => {
      const text = validate(input);
      return Promise.resolve(text === null ? ctx.fail(new ParseError({ input })) : text);
    });
}

const captured: { error?: Error; stack?: string | undefined } = {};

function explodeInBody(): never {
  const created = new Error('body');
  captured.error = created;
  captured.stack = created.stack;
  throw created;
}
function mapperThrows(): never {
  const created = new Error('mapper');
  captured.error = created;
  captured.stack = created.stack;
  throw created;
}
function explodeInMap(): never {
  const created = new Error('map');
  captured.error = created;
  captured.stack = created.stack;
  throw created;
}
function explodeInHandler(): never {
  const created = new Error('handler');
  captured.error = created;
  captured.stack = created.stack;
  throw created;
}
function abortFromHere(controller: AbortController): Error {
  const created = new Error('stop');
  controller.abort(created);
  return created;
}

function stackOf(value: unknown): string {
  return value instanceof Error && typeof value.stack === 'string' ? value.stack : '';
}

// ---------------------------------------------------------------- spec

describe('core/outcome', () => {
  // ------------------------------------------------------------ valid: classification

  it('[B-Cause-coreconc01-01] a returned value is the ok outcome', async () => {
    const outcome = await settled(returning(42));
    expect(outcome).toEqual({ kind: 'ok', value: 42 });
    expect(Object.keys(outcome)).toEqual(['kind', 'value']);
  });

  const failures: [string, unknown][] = [
    ["'text'", 'text'],
    ['{ code: 7 }', { code: 7 }],
    ['NotFound instance', new NotFound({ resource: '/a' })],
    ['undefined', undefined],
    ['null', null],
    ['0', 0],
  ];
  for (const [label, failure] of failures) {
    it(`[B-Cause-coreconc01-01] a failure is reported with the identical failure value: ${label}`, async () => {
      const outcome = await settled(failing(failure));
      expect(outcome.kind).toBe('failure');
      expect(failureOf(outcome)).toBe(failure);
      expect(Object.keys(outcome)).toEqual(['kind', 'error']);
    });
  }

  const thrownValues: [string, unknown][] = [
    ["new Error('x')", new Error('x')],
    ["new TypeError('t')", new TypeError('t')],
    ["'a string'", 'a string'],
    ['{ code: 1 }', { code: 1 }],
    ['undefined', undefined],
    ['null', null],
  ];
  for (const [label, thrown] of thrownValues) {
    it(`[B-Cause-coreconc01-01] a thrown value is reported as the defect, never wrapped: ${label}`, async () => {
      const stackBefore = stackOf(thrown);
      const outcome = await settled(throwing(thrown));
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBe(thrown);
      expect(Object.keys(outcome)).toEqual(['kind', 'defect']);
      if (thrown instanceof Error) {
        expect(stackOf(thrown)).toBe(stackBefore);
        expect(thrown instanceof AggregateError).toBe(false);
        expect(Object.getPrototypeOf(defectOf(outcome))).toBe(Object.getPrototypeOf(thrown));
      }
    });
  }

  it('[B-Cause-coreconc01-01] a throw after an await is also a defect with the same identity', async () => {
    const clock = manualClock();
    const thrown = new Error('late');
    const target = op('target')(async (ctx) => {
      await ctx.sleep(1);
      throw thrown;
    });
    const pending = early(settled(target, { clock }));
    await clock.advance(1);
    const outcome = await pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(thrown);
  });

  it('[B-Cause-coreconc01-01] an abort is reported as aborted with the signal reason', async () => {
    const clock = manualClock();
    const reason = { why: 'stop' };
    const target = op('target')(async (ctx) => {
      await ctx.sleep(1000);
    });
    const outcome = await settleAborted(target, reason, { clock });
    expect(outcome.kind).toBe('aborted');
    expect(reasonOf(outcome)).toBe(reason);
    expect(Object.keys(outcome)).toEqual(['kind', 'reason']);
  });

  const falsyReasons: [string, unknown][] = [
    ['0', 0],
    ["''", ''],
    ['null', null],
    ['false', false],
  ];
  for (const [label, reason] of falsyReasons) {
    it(`[B-Cause-coreconc01-01] falsy abort reasons are kept as they are: ${label}`, async () => {
      const outcome = await settleAborted(abortAware(), reason);
      expect(outcome.kind).toBe('aborted');
      expect(reasonOf(outcome)).toBe(reason);
    });
  }

  it('[B-Effect-coreconc02-11] an abort without a reason reports the platform AbortError', async () => {
    const controller = new AbortController();
    const outcome = await settleThenAbort(abortAware(), controller, () => {
      controller.abort();
    });
    expect(outcome.kind).toBe('aborted');
    const reason = reasonOf(outcome);
    expect(reason).toBeInstanceOf(DOMException);
    expect(reason instanceof DOMException ? reason.name : '').toBe('AbortError');
    expect(reason).toBe(controller.signal.reason);
  });

  it('[B-Effect-coreconc02-11] an abort with an Error shows the aborting call site', async () => {
    const controller = new AbortController();
    let created: Error | undefined;
    const outcome = await settleThenAbort(abortAware(), controller, () => {
      created = abortFromHere(controller);
    });
    expect(outcome.kind).toBe('aborted');
    expect(created).toBeInstanceOf(Error);
    expect(reasonOf(outcome)).toBe(created);
    expect(stackOf(reasonOf(outcome))).toContain('abortFromHere');
  });

  const branchRows: [string, () => Op<unknown, string>, string, unknown][] = [
    ['returns 42', () => returning(42), 'ok', 42],
    ['fails with test error', () => failing('test error'), 'failure', 'test error'],
    ['throws the Error E', () => throwing(new Error('E')), 'defect', undefined],
  ];
  for (const [source, build, branch, data] of branchRows) {
    it(`[B-Effect-coreconc02-07] exactly one branch of a switch on kind runs: ${source}`, async () => {
      const log: string[] = [];
      const seen: unknown[] = [];
      const wrapped = await run(settle(build()));
      if (wrapped.kind !== 'ok') {
        throw new Error(`settle itself ended ${wrapped.kind}`);
      }
      const o = wrapped.value;
      switch (o.kind) {
        case 'ok':
          log.push('ok');
          seen.push(o.value);
          break;
        case 'failure':
          log.push('failure');
          seen.push(o.error);
          break;
        case 'defect':
          log.push('defect');
          seen.push(o.defect);
          break;
        case 'aborted':
          log.push('aborted');
          seen.push(o.reason);
          break;
      }
      expect(typeof o).toBe('object');
      expect(o).not.toBeNull();
      expect(log).toEqual([branch]);
      if (branch === 'defect') {
        expect(seen[0]).toBeInstanceOf(Error);
        expect((seen[0] as Error).message).toBe('E');
      } else {
        expect(seen).toEqual([data]);
      }
    });
  }

  it('[B-Effect-coreconc02-07] nothing runs before the op is executed and the follow-up runs once', async () => {
    const clock = manualClock();
    const reads = spy(() => undefined);
    const counting = {
      now: () => {
        reads.fn();
        return clock.now();
      },
      sleep: (ms: number, options?: SleepOptions) => {
        reads.fn();
        return clock.sleep(ms, options);
      },
    };
    const target = op('target')(async (ctx) => {
      await ctx.sleep(10);
      return 42;
    });
    const followUp = spy((o: Result<number, never>) => (o.kind === 'ok' ? o.value * 2 + 100 : 0));
    const settledOp = settle(target);
    const composed = map(settledOp, followUp.fn);
    expect(followUp.calls.length).toBe(0);
    expect(reads.calls.length).toBe(0);
    const pending = early(run(composed, {}, { clock: counting }));
    await clock.advance(10);
    expect(await pending).toEqual({ kind: 'ok', value: 184 });
    expect(followUp.calls.length).toBe(1);
  });

  it('[B-Effect-coreconc02-07] settle is always asynchronous and never rejects for defects or aborts', async () => {
    const thrown = new Error('E');
    const first = settle(throwing(thrown))({}, {});
    expect(first).toBeInstanceOf(Promise);
    expect(await first).toEqual({
      kind: 'ok',
      value: { kind: 'defect', defect: thrown },
    });

    const controller = new AbortController();
    const second = settle(abortAware())({}, { signal: controller.signal });
    expect(second).toBeInstanceOf(Promise);
    await flush();
    controller.abort('stop');
    const result = await second;
    expect(result.kind === 'ok').toBe(true);
    expect(result).toEqual({
      kind: 'ok',
      value: { kind: 'aborted', reason: 'stop' },
    });
  });

  // ------------------------------------------------------------ recipes

  it('[B-Effect-coreconc01-76] settle, report, pass on the failure unchanged', async () => {
    const log: string[] = [];
    const failure = 'e1';
    const result = await run(logging(failing(failure), log));
    expect(log).toEqual(['failure']);
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error : undefined).toBe(failure);
  });

  it('[B-Effect-coreconc01-76] the same recipe passes a defect on by rethrowing it', async () => {
    const log: string[] = [];
    const thrown = new Error('E');
    const outcome = await settled(logging(throwing(thrown) as Op<unknown, string>, log));
    expect(log).toEqual(['defect']);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(thrown);
  });

  it('[B-Effect-coreconc01-76] the same recipe sees an abort and passes it on', async () => {
    const log: string[] = [];
    const outcome = await settleAborted(logging(abortAware() as Op<unknown, string>, log), 'halt');
    expect(log).toEqual(['aborted']);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-Effect-coreconc01-76] the same recipe passes an ok value on', async () => {
    const log: string[] = [];
    const result = await run(logging(returning(7) as Op<unknown, string>, log));
    expect(log).toEqual(['ok']);
    expect(result).toEqual({ kind: 'ok', value: 7 });
  });

  it('[B-Effect-coreconc01-87] conditional recovery on a matching failure', async () => {
    const recipe = onlyFailureE1(failing('e1'), (error) => 'recovered: ' + error);
    expect(await run(recipe)).toEqual({ kind: 'ok', value: 'recovered: e1' });
  });

  it('[B-Effect-coreconc01-87] conditional replacement with a new failure', async () => {
    const recipe = onlyFailureE1(failing('e1'), (_error, ctx) => ctx.fail('e2'));
    expect(await run(recipe)).toEqual({ kind: 'failure', error: 'e2' });
  });

  it('[B-Effect-coreconc01-87] a tap-like step runs once and the failure passes on as e1', async () => {
    const log: string[] = [];
    const recipe = onlyFailureE1(failing('e1'), (error, ctx) => {
      log.push('tap');
      return ctx.fail(error);
    });
    const result = await run(recipe);
    expect(log).toEqual(['tap']);
    expect(result).toEqual({ kind: 'failure', error: 'e1' });
  });

  it('[B-Effect-coreconc01-87] a non-matching failure triggers nothing', async () => {
    const log: string[] = [];
    const recipe = onlyFailureE1(failing('other'), (error, ctx) => {
      log.push('handler');
      return ctx.fail(error);
    });
    const result = await run(recipe);
    expect(log).toEqual([]);
    expect(result).toEqual({ kind: 'failure', error: 'other' });
  });

  it('[B-Effect-coreconc01-87] on success no failure handler runs', async () => {
    const log: string[] = [];
    const recipe = onlyFailureE1(returning(42), () => {
      log.push('handler');
      return 'unexpected';
    });
    const result = await run(recipe);
    expect(log).toEqual([]);
    expect(result).toEqual({ kind: 'ok', value: 42 });
  });

  const exitRows: [string, () => Op<unknown, string>, string, unknown][] = [
    ['returns 42', () => returning(42), 'success:42', { kind: 'ok', value: 42 }],
    ['fails with e1', () => failing('e1'), 'other:failure', { kind: 'failure', error: 'e1' }],
  ];
  for (const [label, build, entry, ending] of exitRows) {
    it(`[B-Effect-coreconc01-87] an exit-style handler also runs for success: ${label}`, async () => {
      const log: string[] = [];
      const recipe = op<{ errors: string }>('recipe')(async (ctx) => {
        const outcome = await ctx.use(settle(build()));
        log.push(
          outcome.kind === 'ok' ? 'success:' + String(outcome.value) : 'other:' + outcome.kind,
        );
        return passOn(outcome, ctx);
      });
      const result = await run(recipe);
      expect(log).toEqual([entry]);
      expect(result).toEqual(ending);
    });
  }

  it('[B-Effect-coreconc01-80] dropping the outcome swallows a defect', async () => {
    const body = op('body')(async (ctx) => {
      const dropped = await ctx.use(settle(throwing(new Error('E'))));
      expect(dropped.kind).toBe('defect');
      return 'continued';
    });
    expect(await run(body)).toEqual({ kind: 'ok', value: 'continued' });
  });

  it('[B-Effect-coreconc01-80] dropping the outcome swallows an abort of the sub-op', async () => {
    const controller = new AbortController();
    const seen: string[] = [];
    const body = op('body')(async (ctx) => {
      const dropped = await ctx.use(settle(abortAware()));
      seen.push(dropped.kind);
      return ctx.signal.aborted;
    });
    const pending = early(run(body, {}, { signal: controller.signal }));
    await flush();
    controller.abort('stop');
    expect(await pending).toEqual({ kind: 'ok', value: true });
    expect(seen).toEqual(['aborted']);
  });

  it('[B-Effect-coreconc01-80] dropping the outcome of a successful sub-op changes nothing', async () => {
    const body = op('body')(async (ctx) => {
      const dropped = await ctx.use(settle(returning(1)));
      expect(dropped).toEqual({ kind: 'ok', value: 1 });
      return 'done';
    });
    expect(await run(body)).toEqual({ kind: 'ok', value: 'done' });
  });

  function counter() {
    const counts = new Map<string, number>();
    return {
      add(n: number, attrs: { outcome: string }): void {
        counts.set(attrs.outcome, (counts.get(attrs.outcome) ?? 0) + n);
      },
      sum(attr?: string): number {
        let total = 0;
        for (const [key, value] of counts) {
          if (attr === undefined || key === attr) total += value;
        }
        return total;
      },
    };
  }

  function counted(sub: Op<unknown, number>, c: ReturnType<typeof counter>): Op<unknown, number> {
    return op<{ errors: number }>('outcome-1065')(async (ctx) => {
      const outcome = await ctx.use(settle(sub));
      c.add(1, { outcome: outcome.kind });
      switch (outcome.kind) {
        case 'ok':
          return outcome.value;
        case 'failure':
          return ctx.fail(outcome.error);
        case 'defect':
          throw outcome.defect;
        case 'aborted':
          throw outcome.reason;
      }
    });
  }

  it('[B-Metric-coreother03-01] counting outcomes by kind with one counter and an attribute', async () => {
    const c = counter();
    const first = await run(counted(returning(1), c));
    expect([c.sum(), c.sum('failure'), c.sum('defect')]).toEqual([1, 0, 0]);
    const second = await run(counted(failing(1), c));
    expect([c.sum(), c.sum('failure'), c.sum('defect')]).toEqual([2, 1, 0]);
    const third = await run(counted(throwing(1), c));
    expect([c.sum(), c.sum('failure'), c.sum('defect')]).toEqual([3, 1, 1]);
    expect(first).toEqual({ kind: 'ok', value: 1 });
    expect(second).toEqual({ kind: 'failure', error: 1 });
    expect(third).toEqual({ kind: 'defect', defect: 1 });
  });

  it('[B-Metric-coreother03-01] an aborted op is counted as aborted and not as a failure', async () => {
    const c = counter();
    const controller = new AbortController();
    const pending = early(
      settled(counted(abortAware() as Op<unknown, number>, c), {
        signal: controller.signal,
      }),
    );
    await flush();
    controller.abort('halt');
    const outcome = await pending;
    expect(c.sum('aborted')).toBe(1);
    expect(c.sum('failure')).toBe(0);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  // ------------------------------------------------------------ asResult

  it('[B-SchemaParser-schema05-04] asResult turns a typed failure into a value', async () => {
    expect(await run(asResult(failing('bad')))).toEqual({
      kind: 'ok',
      value: { kind: 'failure', error: 'bad' },
    });
    const failure = { code: 'bad' };
    const body = op<{ errors: { code: string } }>('body')(async (ctx) => {
      const r = await ctx.use(asResult(failing(failure)));
      if (r.kind === 'failure') return ctx.fail(r.error);
      if (r.kind !== 'ok') throw new Error(`unexpected ${r.kind}`);
      return r.value;
    });
    const result = await run(body);
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error : undefined).toBe(failure);
  });

  it('[B-SchemaParser-schema05-04] asResult of a success is the success data', async () => {
    expect(await run(asResult(returning(5)))).toEqual({
      kind: 'ok',
      value: { kind: 'ok', value: 5 },
    });
  });

  it('[B-SchemaParser-schema05-03] asResult does not hide a defect or an abort', async () => {
    const thrown = new Error('E');
    const defect = await settled(asResult(throwing(thrown)));
    expect(defect.kind).toBe('defect');
    expect(defectOf(defect)).toBe(thrown);
    const aborted = await settleAborted(asResult(abortAware()), 'halt');
    expect(aborted).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  // ------------------------------------------------------------ schema-style failures

  it('[B-SchemaParser-schema05-04] a rejected input is a failure tagged ParseError', async () => {
    const outcome = await settled(decodeLike(() => null)('bad'));
    expect(outcome.kind).toBe('failure');
    const error = failureOf(outcome);
    expect(error).toBeInstanceOf(ParseError);
    expect(error instanceof ParseError ? error.name : '').toBe('ParseError');
  });

  it('[B-SchemaParser-schema05-04] run resolves a failure whose error is the very ParseError (re-based, DL-27: no OpFailure)', async () => {
    const target = decodeLike(() => null)('bad');
    const outcome = await settled(target);
    expect(outcome.kind).toBe('failure');
    const viaRun = await run(target);
    expect(viaRun.kind).toBe('failure');
    const error = viaRun.kind === 'failure' ? viaRun.error : undefined;
    expect(error).toBeInstanceOf(ParseError);
    // each run builds a fresh ParseError, so the two runs are compared structurally
    expect(error).toEqual(failureOf(outcome));
  });

  it('[B-SchemaParser-schema05-04] valid input gives the validator output through all three shapes', async () => {
    const target = decodeLike(() => 'OK')('good');
    expect(await settled(target)).toEqual({ kind: 'ok', value: 'OK' });
    const asRun = await run(asResult(target));
    expect(asRun).toEqual({ kind: 'ok', value: { kind: 'ok', value: 'OK' } });
    expect(await run(target)).toEqual({ kind: 'ok', value: 'OK' });
    const r = asRun.kind === 'ok' ? asRun.value : undefined;
    expect(r?.kind === 'ok' ? r.value : undefined).toBe('OK');
  });

  it('[B-SchemaParser-schema05-03] a validator that throws is a defect with the identical thrown value', async () => {
    const thrown = new Error('V');
    const target = decodeLike(() => {
      throw thrown;
    })('x');
    const outcome = await settled(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(thrown);
    const viaRun = await run(target);
    expect(viaRun).toEqual({ kind: 'defect', defect: thrown });
    expect(viaRun.kind === 'defect' && Object.is(viaRun.defect, thrown)).toBe(true);
  });

  it('[B-SchemaParser-schema05-03] building the decoding op does not throw, running it does', async () => {
    const validator = spy((): string | null => {
      throw new Error('V');
    });
    const decode = decodeLike(validator.fn);
    const built = decode('input');
    expect(validator.calls.length).toBe(0);
    const outcome = await settled(built);
    expect(validator.calls.length).toBe(1);
    expect(outcome.kind).toBe('defect');
  });

  it('[B-SchemaParser-schema05-03] a throw inside a union member stops later members', async () => {
    const thrown = new Error('V');
    const memberB = spy((): string | null => 'B');
    const first = decodeLike(() => {
      throw thrown;
    })('x');
    const target = orElse(first, () => decodeLike(memberB.fn)('x'));
    const outcome = await settled(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(thrown);
    expect(memberB.calls.length).toBe(0);
  });

  it('[B-SchemaParser-schema05-03] a throw inside a nested element is a defect, a rejection inside it is a failure', async () => {
    const thrown = new Error('V');
    function overList(validate: (input: string) => string | null): Op<string[], ParseError> {
      const decode = decodeLike(validate);
      return op<{ errors: ParseError }>('outcome-1217')(async (ctx) => {
        const out: string[] = [];
        for (const item of ['ok1', 'boom', 'ok2']) {
          out.push(await ctx.use(decode(item)));
        }
        return out;
      });
    }
    const throwsOnBoom = await settled(
      overList((s) => {
        if (s === 'boom') throw thrown;
        return s;
      }),
    );
    expect(throwsOnBoom.kind).toBe('defect');
    expect(defectOf(throwsOnBoom)).toBe(thrown);
    const rejectsBoom = await settled(overList((s) => (s === 'boom' ? null : s)));
    expect(rejectsBoom.kind).toBe('failure');
    expect(failureOf(rejectsBoom)).toBeInstanceOf(ParseError);
  });

  it('[B-SchemaParser-schema05-03] a throwing validator under asResult and a custom check', async () => {
    const thrown = new Error('V');
    const check = decodeLike((s) => {
      if (s.length >= 0) throw thrown;
      return s;
    });
    const viaCheck = await run(asResult(check('x')));
    expect(viaCheck).toEqual({ kind: 'defect', defect: thrown });
    const viaTransform = await run(
      asResult(
        map(decodeLike((s) => s)('x'), () => {
          throw thrown;
        }),
      ),
    );
    expect(viaTransform).toEqual({ kind: 'defect', defect: thrown });
  });

  it('[B-Data-coreother02-03] a tagged failure instance is reported as the failure and can be recovered', async () => {
    const failure = new NotFound({ resource: '/test' });
    const source = op<{ errors: NotFound | Other }>('source')((ctx) => ctx.fail(failure));
    const outcome = await settled(source);
    expect(outcome.kind).toBe('failure');
    const error = failureOf(outcome);
    expect(error).toBe(failure);
    expect(failure.name).toBe('NotFound');
    expect(failure.resource).toBe('/test');
    const recovered = recover(source, {
      NotFound: (e) => 'caught: ' + e.resource,
    });
    expect(await run(recovered)).toEqual({
      kind: 'ok',
      value: 'caught: /test',
    });
    const untouched = await run(recover(source, { Other: () => 'other' }));
    expect(untouched.kind).toBe('failure');
    expect(untouched.kind === 'failure' ? untouched.error : undefined).toBe(failure);
  });

  // ------------------------------------------------------------ defects from user code

  it('[B-Cause-coreconc01-05] a defect thrown by an op body keeps its native stack', async () => {
    const outcome = await settled(
      op('outcome-1276')(() => {
        explodeInBody();
        return Promise.resolve(1);
      }),
    );
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(captured.error);
    // rstest's source-map remapping renames frames after the call-site parameter, so the
    // native-stack guarantee is asserted as: the stack string is exactly the one captured at the throw.
    expect(stackOf(defectOf(outcome))).toBe(captured.stack);
    expect(stackOf(defectOf(outcome))).toContain('outcome.spec.ts');
  });

  it('[B-Cause-coreconc01-05] a defect thrown by an airlock classifier', async () => {
    const target = airlock({ classify: mapperThrows })(() => rejecting('r'));
    const outcome = await settled(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(captured.error);
    // rstest's source-map remapping renames frames after the call-site parameter, so the
    // native-stack guarantee is asserted as: the stack string is exactly the one captured at the throw.
    expect(stackOf(defectOf(outcome))).toBe(captured.stack);
    expect(stackOf(defectOf(outcome))).toContain('outcome.spec.ts');
  });

  it('[B-Cause-coreconc01-05] a defect thrown by a map callback', async () => {
    const outcome = await settled(map(returning(1), explodeInMap));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(captured.error);
    // rstest's source-map remapping renames frames after the call-site parameter, so the
    // native-stack guarantee is asserted as: the stack string is exactly the one captured at the throw.
    expect(stackOf(defectOf(outcome))).toBe(captured.stack);
    expect(stackOf(defectOf(outcome))).toContain('outcome.spec.ts');
  });

  it('[B-Cause-coreconc01-05] a defect thrown by an orElse handler', async () => {
    const outcome = await settled(orElse(failing('x'), explodeInHandler));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(captured.error);
    // rstest's source-map remapping renames frames after the call-site parameter, so the
    // native-stack guarantee is asserted as: the stack string is exactly the one captured at the throw.
    expect(stackOf(defectOf(outcome))).toBe(captured.stack);
    expect(stackOf(defectOf(outcome))).toContain('outcome.spec.ts');
    const defect = defectOf(outcome);
    expect(defect instanceof AggregateError).toBe(false);
    expect(Object.getPrototypeOf(defect)).toBe(Error.prototype);
  });

  // ------------------------------------------------------------ exceptional: cleanup that throws

  it('[B-Effect-coreconc01-74] a body that succeeds but whose finally throws is a defect, never ok', async () => {
    const cleanupError = new Error('cleanup');
    const target = op('target')(async () => {
      try {
        await Promise.resolve();
        return 'value';
      } finally {
        throwNow(cleanupError);
      }
    });
    const outcome = await settled(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc01-74] a reporting step that throws after the body succeeded is a defect', async () => {
    const reported = new Error('R');
    const report = (outcome: Result<number, never>): Promise<never> =>
      rejecting(outcome.kind === 'ok' ? reported : undefined);
    const target = op('target')(async (ctx) => {
      const o = await ctx.use(settle(returning(1)));
      await report(o);
    });
    const outcome = await settled(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(reported);
  });

  it('[B-Effect-coreconc01-74] twenty thousand nested settle-and-rethrow layers finish', async () => {
    const last = new Error('LAST');
    let current: Op<unknown> = throwing(last);
    for (let layer = 0; layer < 20_000; layer += 1) {
      const inner = current;
      current = op('outcome-1359')(async (ctx) => {
        const o = await ctx.use(settle(inner));
        if (o.kind === 'defect') throw o.defect;
        return undefined;
      });
    }
    const outcome = await settled(current);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(last);
  }, 60_000);

  it('[B-Effect-coreconc01-73] a typed failure followed by a throwing cleanup is a defect with the failure errors', async () => {
    const cleanupError = new Error('C');
    const target = op<{ errors: string }>('target')(async (ctx) => {
      await using guard = disposer(() => rejecting(cleanupError));
      guard.touch();
      return ctx.fail('e1');
    });
    const outcome = await settled(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
    expect(suppressedOf(outcome)).toEqual(['e1']);
    expect(defectOf(outcome) instanceof SuppressedError).toBe(false);
  });

  it('[B-Effect-coreconc01-73] a throwing reporter in a finally block after a typed failure', async () => {
    const reported = new Error('R');
    const target = op<{ errors: string }>('target')(async (ctx) => {
      try {
        await ctx.use(failing('e1'));
      } finally {
        await rejecting(reported);
      }
    });
    const outcome = await settled(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(reported);
    expect(suppressedOf(outcome)).toEqual(['e1']);
  });

  it('[B-Effect-coreconc01-73] several throwing cleanups after a failure keep the first as the defect and the rest as errors in order', async () => {
    const c1 = new Error('C1');
    const c2 = new Error('C2');
    const target = op<{ errors: string }>('target')(async (ctx) => {
      await using first = disposer(() => rejecting(c2));
      await using second = disposer(() => rejecting(c1));
      first.touch();
      second.touch();
      return ctx.fail('e1');
    });
    const outcome = await settled(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(c1);
    expect(suppressedOf(outcome)).toEqual(['e1', c2]);
  });

  it('[B-Effect-coreconc01-73] an abort followed by a throwing cleanup still runs the outer cleanup', async () => {
    const c = new Error('C');
    const log: string[] = [];
    const inner = op('inner')(async (ctx) => {
      try {
        await untilAborted(ctx.signal);
      } finally {
        throwNow(c);
      }
    });
    const outer = op('outer')(async (ctx) => {
      try {
        await ctx.use(inner);
      } finally {
        log.push('outer');
      }
    });
    const outcome = await settleAborted(outer, 'halt');
    expect(log).toEqual(['outer']);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(c);
    expect(suppressedOf(outcome)).toEqual(['halt']);
  });

  function abortCleanupThrows(thrown: unknown): Op<never> {
    return op('outcome-1440')<never>(async (ctx) => {
      try {
        return await untilAborted(ctx.signal);
      } finally {
        throwNow(thrown);
      }
    });
  }

  it('[B-Effect-coreconc02-09] abort cleanup that throws an Error without cause gets the reason as its cause', async () => {
    const r1 = new Error('R1');
    const outcome = await settleAborted(abortCleanupThrows(new Error('boom')), r1);
    expect(outcome.kind).toBe('defect');
    const defect = defectOf(outcome);
    expect(defect).toBeInstanceOf(Error);
    expect((defect as Error).message).toBe('boom');
    expect((defect as Error).cause).toBe(r1);
    expect(suppressedOf(outcome)).toEqual([r1]);
  });

  const causeRows: [string, unknown, (defect: unknown) => boolean][] = [
    ["new Error('a')", new Error('a'), (d) => (d as Error).cause === 'halt'],
    [
      "new Error('b', { cause: 'own' })",
      new Error('b', { cause: 'own' }),
      (d) => (d as Error).cause === 'own',
    ],
    ["'plain string'", 'plain string', (d) => d === 'plain string'],
    ['{ code: 3 }', { code: 3 }, (d) => !('cause' in (d as object))],
  ];
  for (const [label, thrown, causeIsRight] of causeRows) {
    it(`[B-Effect-coreconc02-09] the cause is only set when it is free and the thrown value is an Error: ${label}`, async () => {
      const outcome = await settleAborted(abortCleanupThrows(thrown), 'halt');
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBe(thrown);
      expect(suppressedOf(outcome)).toEqual(['halt']);
      expect(causeIsRight(defectOf(outcome))).toBe(true);
    });
  }

  it('[B-Effect-coreconc01-73] lost endings reach settle through the library side channel and never pollute the thrown value', async () => {
    const c = new Error('C');
    const keysBefore = Object.keys(c);
    const source = op<{ errors: string }>('source')(async (ctx) => {
      await using guard = disposer(() => rejecting(c));
      guard.touch();
      return ctx.fail('e1');
    });
    const wrapped = map(
      map(source, (v) => v),
      (v) => v,
    );
    const outcome = await settled(wrapped);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(c);
    expect(suppressedOf(outcome)).toEqual(['e1']);
    expect(Object.keys(c)).toEqual(keysBefore);
    expect(Object.getOwnPropertySymbols(c)).toEqual([]);
    const x = new Error('X');
    const plain = await settled(throwing(x));
    expect(plain.kind).toBe('defect');
    expect('errors' in plain).toBe(false);
  });

  it('[B-Effect-coreconc01-73] a lost-ending record is used only for the very ending it was written for', async () => {
    const d1 = new Error('D1');
    const d2 = new Error('D2');
    const inner = op<{ errors: string }>('inner')(async (ctx) => {
      await using guard = disposer(() => rejecting(d1));
      guard.touch();
      return ctx.fail('e1');
    });
    const outer = op<{ errors: string }>('outer')(async (ctx) => {
      try {
        await ctx.use(inner);
      } catch (caught) {
        expect(caught).toBe(d1);
        throw d2;
      }
    });
    const outcome = await settled(outer);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(d2);
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc02-11] a rejection counts as an abort only when it is the signal reason', async () => {
    const reason = new Error('R');
    const other = new Error('O');
    const catching = op('catching')(async (ctx) => {
      try {
        await untilAborted(ctx.signal);
      } catch {
        throw other;
      }
    });
    const defect = await settleAborted(catching, reason);
    expect(defect.kind).toBe('defect');
    expect(defectOf(defect)).toBe(other);

    const rethrowing = op('rethrowing')(async (ctx) => {
      try {
        await untilAborted(ctx.signal);
      } catch {
        throw ctx.signal.reason;
      }
    });
    const aborted = await settleAborted(rethrowing, reason);
    expect(aborted).toEqual({ kind: 'aborted', reason });
    expect(reasonOf(aborted)).toBe(reason);

    const gate = deferred<undefined>();
    const ignoring = op('ignoring')(async () => {
      await gate.promise;
      return 'late';
    });
    const controller = new AbortController();
    const late = await settleThenAbort(ignoring, controller, () => {
      controller.abort(reason);
      gate.resolve(undefined);
    });
    expect(late).toEqual({ kind: 'ok', value: 'late' });
  });

  it('[B-Effect-coreconc01-73] precedence: a defect wins over a failure and a failure wins over an abort', async () => {
    const c = new Error('C');
    const withDefect = op<{ errors: string }>('withDefect')(async (ctx) => {
      await using guard = disposer(() => rejecting(c));
      guard.touch();
      return ctx.fail('e1');
    });
    const first = await settled(withDefect);
    expect(first.kind).toBe('defect');
    expect(defectOf(first)).toBe(c);
    expect(suppressedOf(first)).toEqual(['e1']);

    const withFailure = op<{ errors: string }>('withFailure')(async (ctx) => {
      await using guard = disposer(() => Promise.resolve());
      guard.touch();
      await new Promise<void>((resolve) => {
        ctx.signal.addEventListener(
          'abort',
          () => {
            resolve();
          },
          { once: true },
        );
      });
      return ctx.fail('e1');
    });
    const second = await settleAborted(withFailure, 'halt');
    expect(second.kind).toBe('failure');
    expect(failureOf(second)).toBe('e1');
    expect(suppressedOf(second)).toEqual(['halt']);
  });

  it('[B-Effect-coreconc01-73] errors is absent, not empty, when nothing was lost', async () => {
    const outcomes = [
      await settled(returning(1)),
      await settled(failing('e')),
      await settled(throwing(new Error('X'))),
      await settleAborted(abortAware(), 'halt'),
    ];
    expect(outcomes.map((o) => o.kind)).toEqual(['ok', 'failure', 'defect', 'aborted']);
    for (const outcome of outcomes) {
      expect('errors' in outcome).toBe(false);
      expect(keysOf(outcome)).not.toContain('errors');
    }
  });
});
