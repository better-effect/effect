# core/transform

Package `@better-effect/core`, unit `transform`: `map`, `mapError`, `tap`, `orElse` (and the shared rule for values returned by a callback).

```gherkin
# Phase 3 sweep (T-608, DL-27, CF-04): `run` never rejects and resolves the Result: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }` (original thrown object), `{ kind: 'aborted', reason }`, each with optional `errors`. Shorthand `ok(v)` / `err(e)` in a Then line about a run or settle result means the kind forms; since DL-62 asResult / allSettled data use the same kind forms (only `ok` and `failure` there).
Feature: core/transform
  As a developer composing ops
  I want to transform the value, the typed failure, or replace a failure
  so that I can build pipelines whose callbacks run only when they should
  and whose defects and aborts always pass through untouched.

  # Vocabulary used below
  #   "an op that returns v"        = op()(async () => v)
  #   "an op that fails with e"     = op<{ errors: E }>()(async ({ fail }) => fail(e))
  #   "an op that throws x"         = op()(async () => { throw x })
  #   "run(o)" resolves the Result (`{ kind: 'ok' | 'failure' | 'defect' | 'aborted' }`, DL-27); "settle(o)" is the Result reported by `settle`
  #   "manual clock" / "deferred" / "gate" are the local test helpers of the core specs
  #   Every callback below is a spy that records its arguments and its `this`.
  #   Building an op never calls anything; only calling the op does.

  # ------------------------------------------------------------------ map

  @B-Effect-coreconc02-03 @B-Result-coreother04-05 @upstream:EffectEager.test.ts:192 @upstream:Result.test.ts:198
  Scenario: map turns the value of a successful op
    Given an op that returns 5
    When it is wrapped as `map(source, (n) => n * 2)` and run
    Then the result is `{ kind: 'ok', value: 10 }`
    And the callback was called exactly once

  @B-Effect-coreconc02-03 @upstream:EffectEager.test.ts:198
  Scenario: map after a delay on the manual clock
    Given an op that sleeps 1 ms on the run clock and then returns 10
    And the run uses a manual clock
    When `map(source, (n) => n + 5)` is run and the clock advances by 1 ms
    Then the result is `{ kind: 'ok', value: 15 }`
    And before the clock advanced the callback had not been called

  @B-Effect-coreconc02-03 @B-Result-coreother04-05 @upstream:EffectEager.test.ts:213 @upstream:Result.test.ts:208
  Scenario: map is skipped for a typed failure
    Given an op that fails with the string 'error'
    When it is wrapped as `map(source, f)` and run
    Then the result is `{ kind: 'failure', error: 'error' }` with the identical failure value
    And `f` was never called

  @B-Effect-coreconc01-85 @upstream:Effect.test.ts:4004
  Scenario Outline: callbacks receive exactly one argument and no receiver
    Given an op that returns 7
    And a callback declared with <arity> parameters that records `arguments.length` and `this`
    When the callback is used with <combinator> over that op and the op is run
    Then it recorded exactly one argument, equal to the value (or the failure for mapError and orElse)
    And it recorded `this === undefined`

    Examples:
      | combinator | arity | source behaviour |
      | map        | 0     | returns 7        |
      | map        | 3     | returns 7        |
      | tap        | 2     | returns 7        |
      | mapError   | 2     | fails with 'x'   |
      | orElse     | 4     | fails with 'x'   |

  @B-Effect-coreconc02-03 @B-Result-coreother04-05 @D-61 @Q-API-core-01
  Scenario: a promise returned by a map callback is the value as is
    Given an op that returns 1
    And a callback that returns `Promise.resolve(99)`
    When `map(source, callback)` is run
    Then the result is `ok` whose value is that very promise object
    And the promise is not awaited and its resolution is not unwrapped

  @B-Effect-coreconc02-03 @Q-API-core-01
  Scenario: a function returned by a map callback is not run as an op
    Given an op that returns 1
    And a callback that returns a function
    When `map(source, callback)` is run
    Then the result is `ok` whose value is that same function and the function was never called

  # ------------------------------------------------------------------ mapError

  @B-Effect-coreconc02-04 @B-Result-coreother04-05 @upstream:EffectEager.test.ts:268 @upstream:EffectEager.test.ts:276
  Scenario: mapError leaves a successful op alone
    Given an op that returns 5
    When it is wrapped as `mapError(source, g)` and run
    Then the result is `{ kind: 'ok', value: 5 }`
    And `g` was never called

  @B-Effect-coreconc02-04 @B-Result-coreother04-05 @upstream:EffectEager.test.ts:291 @upstream:EffectEager.test.ts:311
  Scenario: mapError rewrites a typed failure
    Given an op that fails with 'original error'
    When it is wrapped as `mapError(source, (e) => e.toUpperCase())` and run
    Then the result is `{ kind: 'failure', error: 'ORIGINAL ERROR' }`
    And the callback received 'original error' exactly once

  @B-Effect-coreconc02-04 @upstream:EffectEager.test.ts:322
  Scenario: mapError after a delay on the manual clock
    Given an op that sleeps 10 ms and then fails with 'late'
    And the run uses a manual clock
    When `mapError(source, (e) => 'wrapped:' + e)` is run and the clock advances by 10 ms
    Then the result is `{ kind: 'failure', error: 'wrapped:late' }`

  @B-Effect-coreconc02-04 @upstream:EffectEager.test.ts:340
  Scenario Outline: both sides combined run exactly one callback
    Given an op that <source>
    When it is wrapped as `map(mapError(source, g), f)` and run
    Then `f` was called <f_calls> time(s) and `g` was called <g_calls> time(s)
    And the result is <result>

    Examples:
      | source           | f_calls | g_calls | result       |
      | returns 3        | 1       | 0       | { kind: 'ok', value: 6 }        |
      | fails with 'bad' | 0       | 1       | { kind: 'failure', error: 'BAD' }   |

  @B-Effect-coreconc01-82 @upstream:Effect.test.ts:3874
  Scenario: a per-tag tap recipe built on mapError runs only for its tag
    Given failures `new NotFound()` (tag 'A'), `new Denied()` (tag 'B') and the plain string 'untagged'
    And the recipe `mapError(sub, (e) => { if (typeof e === 'object' && e.name === 'A') seen.push('A'); return e })`
    When the recipe is run over each failing op in turn
    Then `seen` is ['A'] after the first, still ['A'] after the second, and still ['A'] after the third
    And each run still ends with a typed failure that is the identical failure object

  # ------------------------------------------------------------------ tap

  @B-Result-coreother04-06 @upstream:Result.test.ts:242
  Scenario: tap observes the value once and passes it on
    Given an op that returns 'v'
    And a tap callback that records its argument and returns 'ignored'
    When `tap(source, callback)` is run
    Then the callback was called once with 'v'
    And the result is `{ kind: 'ok', value: 'v' }`, not 'ignored'

  @B-Result-coreother04-06
  Scenario: tap waits for an asynchronous callback before the value passes on
    Given an op that returns 'v'
    And a tap callback that returns a promise resolved only when a gate opens
    When `tap(source, callback)` is run and the gate has not opened
    Then the run is still pending
    When the gate opens
    Then the result is `{ kind: 'ok', value: 'v' }`

  @B-Result-coreother04-06 @upstream:Result.test.ts:242
  Scenario: tap is not called for a typed failure
    Given an op that fails with 'nope'
    When `tap(source, f)` is run
    Then `f` was never called
    And the result is `{ kind: 'failure', error: 'nope' }` with the identical failure value

  # ------------------------------------------------------------------ orElse

  @B-Effect-coreconc02-05 @B-Effect-coreconc01-83 @B-Result-coreother04-07 @upstream:EffectEager.test.ts:357 @upstream:Effect.test.ts:3903 @upstream:Result.test.ts:427
  Scenario: orElse passes a success through without calling the handler
    Given an op that returns 42
    When `orElse(source, h)` is run
    Then the result is `{ kind: 'ok', value: 42 }`
    And `h` was never called

  @B-Effect-coreconc02-05 @B-Result-coreother04-07 @upstream:EffectEager.test.ts:365
  Scenario: orElse with a plain value handler recovers
    Given an op that fails with 'original error'
    When `orElse(source, (e) => 'recovered: ' + e)` is run
    Then the result is `{ kind: 'ok', value: 'recovered: original error' }`

  @B-Effect-coreconc02-05 @upstream:EffectEager.test.ts:373
  Scenario: orElse after a delay on the manual clock
    Given an op that sleeps 20 ms and then fails with 'slow'
    And the run uses a manual clock
    When `orElse(source, (e) => 'recovered: ' + e)` is run and the clock advances by 20 ms
    Then the result is `{ kind: 'ok', value: 'recovered: slow' }`
    And the handler had not been called before the clock advanced

  @B-Effect-coreconc01-83 @B-Result-coreother04-07 @Q-API-core-01 @upstream:Effect.test.ts:3920
  Scenario: orElse handler returning an op that fails replaces the failure
    Given an op that fails with 'e1'
    And a handler that returns an op that fails with 'e2'
    When `orElse(source, handler)` is run
    Then the result is `{ kind: 'failure', error: 'e2' }`

  @B-Effect-coreconc01-83 @B-Result-coreother04-07 @Q-API-core-01 @upstream:Effect.test.ts:4148
  Scenario: orElse handler returning an op that succeeds ends ok with its value
    Given an op that fails with 'e1'
    And a handler that returns an op that returns 'second'
    When `orElse(source, handler)` is run
    Then the result is `{ kind: 'ok', value: 'second' }`

  @B-Effect-coreconc01-83 @Q-API-core-01
  Scenario: the op returned by a handler runs with the same deps and context
    Given an op that needs deps `{ greeting: string }` and fails with 'e1'
    And a handler that returns an op reading `deps.greeting`, `signal` and `now()`
    When it is run with deps `{ greeting: 'hi' }`, a signal S and a manual clock at 1000
    Then the second op saw `deps.greeting === 'hi'`, the signal S (the same object) and `now() === 1000`

  @B-Effect-coreconc01-83 @upstream:Effect.test.ts:4157
  Scenario Outline: a conditional handler leaves a non-matching failure unchanged
    Given an op that fails with <failure>
    And a handler `(e) => isErrorA(e) ? 'fixed' : returnsFailing(e)` where `returnsFailing` is an op that fails with its argument
    When `orElse(source, handler)` is run
    Then the result is <result>

    Examples:
      | failure                | result                              |
      | { _tag: 'ErrorA' }     | { kind: 'ok', value: 'fixed' }                         |
      | { _tag: 'ErrorB' }     | err with the identical object       |
      | 'e1'                   | { kind: 'failure', error: 'e1' }                           |

  @B-Effect-coreconc01-83 @upstream:Effect.test.ts:4404 @upstream:Effect.test.ts:4409
  Scenario: a non-matching failure can be sent on to a chained fallback
    Given an op that fails with { _tag: 'ErrorB' }
    And `orElse(orElse(source, conditionalHandlerForA), (e) => 'fallback')`
    When it is run
    Then the result is `{ kind: 'ok', value: 'fallback' }`
    And the inner handler was called once and the outer handler was called once with the failure it passed on

  @B-Effect-coreconc01-83 @upstream:Effect.test.ts:4573 @upstream:Effect.test.ts:4578
  Scenario: orElse on success passes the value and a handler that re-fails with the same error leaves it unchanged
    Given an op that returns 1 and an op that fails with 'same'
    When each is wrapped in `orElse(source, (e) => opThatFailsWith(e))` and run
    Then the first result is `{ kind: 'ok', value: 1 }` with no handler call
    And the second result is `{ kind: 'failure', error: 'same' }`, the same failure value

  @B-Effect-coreconc01-83 @Q-API-core-01
  Scenario: an asynchronous handler is awaited before it decides
    Given an op that fails with 'e1'
    And a handler that returns a promise resolved with 'late value' only when a gate opens
    When `orElse(source, handler)` is run and the gate has not opened
    Then the run is pending
    When the gate opens
    Then the result is `{ kind: 'ok', value: 'late value' }`

  @B-Effect-coreconc01-83 @Q-API-core-01
  Scenario: a handler may return an op wrapped in a promise
    Given an op that fails with 'e1'
    And an async handler that resolves to an op returning 'from op'
    When `orElse(source, handler)` is run
    Then the result is `{ kind: 'ok', value: 'from op' }`

  @B-Effect-coreconc01-79 @upstream:Effect.test.ts:3669 @upstream:Effect.test.ts:3675
  Scenario: dropping a failure with an undefined-returning handler
    Given an op that fails with 'boom'
    And the global console methods are spies
    When `orElse(source, () => undefined)` is run
    Then the result is `{ kind: 'ok', value: undefined }`
    And no console method was called
    And an op that returns 1 wrapped the same way still gives `ok(1)`

  @B-Effect-coreconc01-84 @B-Effect-coreconc02-06 @upstream:Effect.test.ts:3956 @upstream:EffectEager.test.ts:387 @upstream:EffectEager.test.ts:398
  Scenario Outline: folding both outcomes into one value (re-based: the handler returns a plain value)
    Given the recipe `map(orElse(sub, (e) => onFailure(e)), (v) => onSuccess(v))`
    And `onFailure` returns the text 'failed with ' + message and `onSuccess` returns the text 'got ' + value
    When `sub` <sub> and the recipe is run
    Then the result is always ok, with value <value>
    And exactly one of `onSuccess`, `onFailure` was called, with exactly one argument

    Examples:
      | sub                               | value                                  |
      | returns 'a'                       | 'got a'                                |
      | fails with 'bad'                  | 'got failed with bad'                  |
      | fails with new Error('oops')      | 'got failed with oops'                 |

  @B-Effect-coreconc02-06 @upstream:EffectEager.test.ts:409 @upstream:EffectEager.test.ts:424
  Scenario: folding outcomes after a delay on the manual clock
    Given the folding recipe over an op that sleeps 5 ms and then fails with 'bad'
    And the run uses a manual clock
    When the recipe is run
    Then neither handler has been called yet
    When the clock advances by 5 ms
    Then the result is `{ kind: 'ok', value: 'got failed with bad' }` and each handler ran at most once

  @B-Effect-coreconc02-06 @upstream:EffectEager.test.ts:449
  Scenario: the folding recipe can be run twice and picks one branch each time
    Given the folding recipe over an op that returns 'a' on the first call and fails with 'b' on the second
    When the same wrapped op is run twice
    Then the first result is `{ kind: 'ok', value: 'got a' }` and the second is `{ kind: 'ok', value: 'got failed with b' }`
    And over both runs each handler was called once

  @B-Effect-coreconc01-84 @upstream:Effect.test.ts:3982
  Scenario: a throwing handler in the match recipe is a defect
    Given the recipe `map(orElse(sub, onFailure), onSuccess)` where `onSuccess` throws the error E1
    When `sub` returns 1 and the recipe is settled
    Then the outcome is `{ kind: 'defect', defect: E1 }` with the identical error instance

  @B-Effect-coreconc01-84 @upstream:Effect.test.ts:3994
  Scenario: a defect of the source never reaches the failure handler
    Given the match recipe and a source that throws the error E2
    When the recipe is settled
    Then the outcome is `{ kind: 'defect', defect: E2 }`
    And neither `onFailure` nor `onSuccess` was called

  @B-Effect-coreconc01-89 @upstream:Effect.test.ts:4509
  Scenario: first-success chain stops at the first success
    Given candidates 'first' (fails with 'e1'), 'second' (returns 'success') and 'third' (returns 'never')
    And the chain `orElse(first, () => orElse(second, () => third))`
    When it is run
    Then the result is `{ kind: 'ok', value: 'success' }`
    And only 'first' and 'second' ran, in that order

  @B-Effect-coreconc01-89 @upstream:Effect.test.ts:4528
  Scenario: the loop recipe and the chain end with the last failure when all fail
    Given three candidate ops failing with 'e1', 'e2', 'e3'
    And a helper `firstSuccess(candidates)` written as a body that loops over the candidates, tries each candidate in order with `orElse` and returns the first value
    When it is run
    Then the result is `{ kind: 'failure', error: 'e3' }`
    And the same holds for the nested `orElse` chain over the same candidates

  @B-Effect-coreconc01-89 @upstream:Effect.test.ts:4539
  Scenario: an empty candidate list is a defect
    Given the helper `firstSuccess([])` that throws a `RangeError` when it has no candidate
    When it is settled
    Then the outcome is `{ kind: 'defect' }` carrying that RangeError, never a typed failure

  # ------------------------------------------------------------------ laziness

  @B-Config-coreother01-13 @upstream:Config.test.ts:521
  Scenario Outline: building a combinator runs nothing
    Given a source op whose body increments a counter
    And callbacks that increment their own counters
    When `<expression>` is built but not called
    Then the source counter and every callback counter are 0

    Examples:
      | expression                      |
      | map(source, f)                  |
      | mapError(source, f)             |
      | tap(source, f)                  |
      | orElse(source, f)               |
      | map(orElse(mapError(source, g), f), h) |

  @B-Config-coreother01-13 @upstream:Config.test.ts:521
  Scenario: each run calls the source once and each callback at most once
    Given the op `map(orElse(mapError(source, g), h), f)` where the source fails with 'x'
    When it is run once
    Then the source ran once, `g` once, `h` once and `f` once
    When it is run a second time
    Then each counter went up by exactly one more

  # ------------------------------------------------------------------ config-style recovery

  @B-Config-coreother01-08 @upstream:Config.test.ts:318 @upstream:Config.test.ts:358
  Scenario: a handler runs for a missing key and for an invalid value
    Given a local `class ConfigProblem extends NamedError('ConfigProblem')<{ path: string; reason: 'missing' | 'invalid' }>` whose message names the path
    And `readKey('PORT', env)` is an op failing with ConfigProblem
    When `orElse(readKey('PORT', {}), (error) => 'default for ' + error.message)` is run
    Then the handler received the ConfigProblem with reason 'missing' and the result is `ok` with a text containing 'PORT'
    When the same is run with env `{ PORT: 'abc' }` and reason 'invalid'
    Then the handler ran again and the text contains 'PORT'

  @B-Config-coreother01-08 @upstream:Config.test.ts:365 @upstream:Config.test.ts:393
  Scenario: the handler is not called when the read succeeds, and may return another op
    Given `readKey('PORT', { PORT: '80' })` returns '80'
    When `orElse(readKey('PORT', env), (error) => readKey('FALLBACK_PORT', env))` is run
    Then the result is `{ kind: 'ok', value: '80' }` and the handler was not called
    When the env lacks PORT but has FALLBACK_PORT '81'
    Then the result is `{ kind: 'ok', value: '81' }`

  @B-Config-coreother01-08 @upstream:Config.test.ts:400 @upstream:Config.test.ts:1132 @upstream:Config.test.ts:1150 @upstream:Config.test.ts:1164 @upstream:Config.test.ts:1228
  Scenario: sequential reads fail with their own path
    Given a body that reads 'HOST' then 'PORT' with `use`, each op failing with its own ConfigProblem path
    When the env lacks 'PORT' only
    Then the run ends with the failure whose path is 'PORT'
    And wrapping the body with `orElse(…, (e) => e.path)` ends `{ kind: 'ok', value: 'PORT' }`

  # ------------------------------------------------------------------ invalid: defects and aborts pass through

  @B-Cause-coreconc01-04 @B-Exit-coreconc02-02 @upstream:Cause.test.ts:484 @upstream:Cause.test.ts:501 @upstream:Exit.test.ts:26
  Scenario Outline: no callback runs for a defect and the same thrown value comes out
    Given an op that throws the object X (an Error instance)
    When it is wrapped with <combinator> using a spy callback and settled
    Then the outcome is `{ kind: 'defect' }` and its `defect` is X, the identical instance
    And the spy was never called

    Examples:
      | combinator |
      | map        |
      | mapError   |
      | tap        |
      | orElse     |

  @B-Cause-coreconc01-04 @B-Exit-coreconc02-02 @upstream:Cause.test.ts:508 @upstream:Cause.test.ts:515 @upstream:Exit.test.ts:26
  Scenario Outline: no callback runs for an abort and the same reason comes out
    Given an op that waits on its signal and a caller controller aborted with reason R (a plain object)
    When the op is wrapped with <combinator> using a spy callback, run with that signal and settled
    Then the outcome is `{ kind: 'aborted' }` and its `reason` is R, the identical object
    And the spy was never called

    Examples:
      | combinator |
      | map        |
      | mapError   |
      | tap        |
      | orElse     |

  @B-Cause-coreconc01-04
  Scenario: mapError leaves an ok outcome untouched
    Given an op that returns 'v'
    When `mapError(source, f)` is run
    Then the result is `{ kind: 'ok', value: 'v' }` and `f` was never called

  # ------------------------------------------------------------------ exceptional: throwing callbacks

  @B-Effect-coreconc01-85 @B-Cause-coreconc01-04
  Scenario Outline: a throw inside a callback is a defect with that value
    Given an op that <source>
    And the callback of <combinator> throws the object T
    When the wrapped op is settled
    Then the outcome is `{ kind: 'defect', defect: T }` with the identical object
    And `run` of the same op resolves `{ kind: 'defect', defect: T }` with that same object

    Examples:
      | combinator | source          |
      | map        | returns 1       |
      | mapError   | fails with 'e'  |
      | tap        | returns 1       |
      | orElse     | fails with 'e'  |

  @B-Result-coreother04-06 @B-Result-coreother04-07
  Scenario Outline: a rejection inside an asynchronous callback is a defect
    Given an op that <source>
    And the callback of <combinator> returns a promise rejected with the object T
    When the wrapped op is settled
    Then the outcome is `{ kind: 'defect', defect: T }`

    Examples:
      | combinator | source         |
      | tap        | returns 1      |
      | orElse     | fails with 'e' |

  @B-Effect-coreconc01-56 @D-61 @Q-B-coreconc01-09 @upstream:Effect.test.ts:2649
  Scenario: a callback that aborts its own run stops the next callback
    Given a controller C and an op that returns 1
    And `f1` that calls `C.abort('stop')` and returns 2, and `f2` that records its call
    When `map(map(source, f1), f2)` is run with C's signal and settled
    Then `f1` ran once and `f2` never ran
    And the outcome is `{ kind: 'aborted', reason: 'stop' }`

  @B-Effect-coreconc01-56 @D-61 @upstream:Effect.test.ts:2649
  Scenario Outline: the abort check also guards tap, mapError and orElse
    Given a controller C
    And an inner step that aborts C with 'stop' (a map callback on a successful source, or a mapError callback on a failing source)
    When the next chained step is <next> with a spy callback and the whole is run with C's signal and settled
    Then the spy was never called
    And the outcome is `{ kind: 'aborted', reason: 'stop' }`

    Examples:
      | next                    |
      | tap(…, spy)             |
      | map(…, spy)             |
      | orElse(…, spy)          |

  @B-Effect-coreconc01-90 @upstream:Effect.test.ts:4560
  Scenario: twenty thousand nested orElse layers do not overflow the stack
    Given a chain built by folding 20 000 times: layer 0 is an op failing with 0, layer k is `orElse(layer k-1, (e) => opFailingWith(e + 1))` for the first 19 999 layers
    And the outermost layer (index 20 000) has a handler that throws the error LAST
    And the whole chain is wrapped in an op body whose `finally` increments a counter
    When it is settled
    Then the outcome is `{ kind: 'defect', defect: LAST }` with the identical error
    And no RangeError for stack depth occurred
    And the counter is exactly 1

  @B-Effect-coreconc01-90 @D-61
  Scenario: a handler throw is a defect, so outer handlers are not reached
    Given `orElse(orElse(failing, () => { throw T }), spyOuter)`
    When it is settled
    Then the outcome is a defect with T and `spyOuter` was never called
```
