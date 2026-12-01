# core/scope

Package `@better-effect/core`, unit `scope` (T-1108, H7 core.d.ts section 7): `scope(body, { onExit, abandonAfter })` returns an op that owns the children the body spawns, ends them by one rule, and reports one ending. Also `ScopeOptions` and the defect class `AbandonedWork`.

```gherkin
# Wording: "child" = an op started with `s.spawn`; "outcome" = the value `task.done` resolves with; every ending is the `kind` form of `Result` (`ok`, `failure`, `defect`, `aborted`, the last three with optional `errors`). `settled(x)` = `run(settle(x))` unwrapped.
@core @scope
Feature: core/scope
  As a developer fanning out concurrent work
  I want `scope(body, options)` to own its children, end them by a stated rule and report one ending
  so that no child outlives the region that started it and no ending is lost silently.

  # Local fixtures
  #   gate = a deferred the spec opens by hand; clock = a manual clock passed to the run
  #   watcher(name) = an op named `name` that waits on its own signal, logs '<name>:aborted' and rethrows
  #   (async cleanup variant: it first awaits a gate, then logs '<name>:cleanup end')
  #   stubborn(name) = an op named `name` that ignores its signal and waits on a gate
  #   controller = AbortController whose signal is the run's signal
  #   All ops are built with op('<name>'); an arrow function written inline in `s.spawn(...)` has no name

  # ------------------------------------------------------------------ valid: ending the children (DL-28)

  @DL-28 @DL-17
  Scenario: onExit 'join' waits for every child and does not abort them
    Given a child that waits at a gate, records `signal.aborted` after it, and returns 'child'
    When the run of `scope(async (s) => { s.spawn(child); return 1 }, { onExit: 'join' })` is started
    Then after the body has returned the run is still pending and the child was not aborted
    When the gate opens
    Then the run settles `{ kind: 'ok', value: 1 }` and the child recorded `aborted === false`

  @DL-28
  Scenario: onExit 'abort' aborts children when the body returns and waits for their cleanup
    Given a watcher child whose abort cleanup waits at a gate before it logs 'cleanup end'
    When the run of `scope(async (s) => { s.spawn(child); return 1 }, { onExit: 'abort' })` is started and the body has returned
    Then the child logged its abort but the run is still pending
    When the gate opens
    Then the run settles `{ kind: 'ok', value: 1 }` and 'cleanup end' was logged before it

  @DL-28
  Scenario Outline: without onExit the default is abort
    Given the same watcher child as above
    When the scope is built as <form> and its body spawns the child and returns 1
    Then the child sees its signal abort when the body returns
    And the run settles `{ kind: 'ok', value: 1 }`

    Examples:
      | form                                   |
      | `scope(body)`                          |
      | `scope(body, {})`                      |
      | `scope(body, { abandonAfter: 1000 })`  |

  @DL-28
  Scenario: a scope with no children ends at once with the body's value
    Given a manual clock
    When `scope(async () => 'done', { onExit: 'join' })` is run
    Then the result is `{ kind: 'ok', value: 'done' }` and no timer was ever scheduled on the clock

  @DL-28
  Scenario: four children sleeping 1000 ms are joined when the body returns
    Given a manual clock and four children that each `sleep(1000)` on it and then log 'done'
    When the body spawns the four and returns under onExit 'join', and the clock advances by 500 ms
    Then the run is pending and the log is empty
    When the clock advances by another 500 ms
    Then the run settles ok and the log holds four 'done' entries

  @DL-28
  Scenario: an inner scope is not delayed by a child of an outer scope
    Given an op body that opens an outer scope, spawns a child that never ends on its own into it, and inside the outer body awaits an inner `scope(async () => 1, { onExit: 'join' })` with `use`
    Then the inner scope resolves 1 while the outer child is still running
    And the outer scope's `s.size` is 1 at that moment

  @DL-28
  Scenario: a resource declared inside the body is disposed when the body returns, before children are ended
    Given a body with `await using r` (logging 'resource disposed') that spawns a child logging 'child done' after 100 ms on a manual clock and returns, under onExit 'join'
    When the clock advances by 100 ms
    Then the log is ['resource disposed', 'child done']

  @DL-28
  Scenario: a resource acquired outside the scope is disposed after every child has ended
    Given an op body with `await using r` (logging 'resource disposed') that then runs a scope with onExit 'abort' whose child logs 'child cleanup' in its abort handler
    When the op runs
    Then the log is ['child cleanup', 'resource disposed']

  @DL-28
  Scenario: deps and clock of the scope's run reach every child
    Given a child that returns `deps.tag` and `now()` and a manual clock at 500
    When a scope with deps `{ tag: 'T' }` spawns it, awaits `done`, and returns the outcome
    Then the outcome is ok with 'T' and 500

  # ------------------------------------------------------------------ size and the handle

  @DL-28
  Scenario: s.size counts running children and goes back to 0
    Given children A and B waiting at separate gates
    Then `s.size` is 2
    When A's gate opens and A's done is awaited
    Then `s.size` is 1
    When B's gate opens and B's done is awaited
    Then `s.size` is 0

  @DL-28
  Scenario Outline: a finished child is forgotten at once however it ended
    Given a child that ends by <ending>
    When its `task.done` has resolved inside the body
    Then `s.size` is 0 and the outcome is <outcome>

    Examples:
      | ending                                          | outcome                                |
      | returning 'v'                                   | `{ kind: 'ok', value: 'v' }`           |
      | failing with 'e'                                | `{ kind: 'failure', error: 'e' }`      |
      | throwing the Error X                            | `{ kind: 'defect', defect: X }`        |
      | being aborted by `task.abort('r')`              | `{ kind: 'aborted', reason: 'r' }`     |

  @DL-28
  Scenario: any number of waiters can await done and it never rejects
    Given a child that returns 42 after a gate and another that fails with 'bad'
    When two waiters await the first child's done and `Promise.all` awaits both done promises
    Then both waiters get `{ kind: 'ok', value: 42 }`
    And the second outcome is `{ kind: 'failure', error: 'bad' }` and no promise rejected

  # ------------------------------------------------------------------ spawn

  @DL-28
  Scenario: spawn runs the child body synchronously up to its first await
    Given a child that logs 'first', awaits a gate, logs 'second' and returns 7
    When the body calls `s.spawn(child)` and logs 'after spawn' on the next line
    Then the log is ['first', 'after spawn']
    When the gate opens
    Then 'second' is logged and `task.done` resolves `{ kind: 'ok', value: 7 }`

  @DL-28
  Scenario: spawning into a closed scope runs nothing and done resolves aborted
    Given a scope handle captured from a body whose scope has already ended
    When `leaked.spawn(child)` is called with a child that logs 'ran'
    Then 'ran' is never logged
    And `done` resolves `{ kind: 'aborted', reason }` where the reason is a DOMException named 'AbortError'

  @DL-28
  Scenario: a child whose own signal is already aborted never starts its body
    Given a child that logs 'ran' and a signal aborted with 'pre'
    When `s.spawn(child, { signal })` is called
    Then 'ran' is never logged and `done` resolves `{ kind: 'aborted', reason: 'pre' }`
    And the scope itself does not fail

  @DL-28
  Scenario: a child that aborts the caller while it starts is still owned and waited for
    Given a controller as the run signal and a child whose first synchronous step aborts it and whose abort cleanup waits at a gate and then logs 'child cleanup'
    When the body spawns the child
    Then the scope stays pending until the gate opens
    And the run settles `{ kind: 'aborted', reason }` with the controller's reason, after 'child cleanup' was logged

  @DL-28
  Scenario: spawning with a key held by a running child aborts that child first
    Given a watcher child A spawned with key 'slot' and recording its signal
    When a child B is spawned with the same key
    Then A's signal is already aborted when B's body starts
    And A's done resolves aborted and `s.size` is 1 afterwards

  # ------------------------------------------------------------------ own aborts do not fail the scope

  @DL-28
  Scenario: aborting a child through its spawn signal does not fail the scope
    Given a controller C, child A spawned with `{ signal: C.signal }` and a sibling B waiting at a gate
    When `C.abort('mine')` is called
    Then A's done resolves `{ kind: 'aborted', reason: 'mine' }` and the scope's signal is not aborted
    When B's gate opens
    Then the scope ends ok

  @DL-28
  Scenario: task.abort(reason) ends only that child
    Given children A and B waiting on their signals
    When `A.abort('only-a')` is called
    Then A's done resolves aborted with 'only-a', B still runs and the scope has not failed
    When the body then returns under onExit 'abort'
    Then the scope ends ok

  @DL-28
  Scenario: aborting a child with asynchronous cleanup: cleanup runs once and ends before the parent resumes
    Given a child that logs 'acquired', waits on its signal, then in its abort handler logs 'cleanup start', awaits a microtask and logs 'cleanup end'
    When the body calls `task.abort('x')` after 'acquired', awaits `task.done` and logs 'parent resumed'
    Then the log is ['acquired', 'cleanup start', 'cleanup end', 'parent resumed']
    And the outcome is `{ kind: 'aborted', reason: 'x' }`

  # ------------------------------------------------------------------ fail-fast

  @DL-28 @DL-46
  Scenario: a child failure aborts the siblings and the scope ends with that failure
    Given child A waiting on its signal and recording the abort reason, and child B failing with 'fail'
    When `settled(scope(spawn A; spawn B; return 1))` runs
    Then the outcome is `{ kind: 'failure', error: 'fail' }` with no `errors`
    And A recorded the abort reason 'fail' and had ended before the scope settled

  @DL-46
  Scenario: a later failure of a sibling is listed in errors behind the first
    Given child A failing with 'first' and child B failing with 'second' one turn later, both ignoring their signal for that turn
    When the scope is settled
    Then the outcome is `{ kind: 'failure', error: 'first', errors: ['second'] }`
    And the aborts the scope itself caused are not listed

  @DL-28 @DL-46
  Scenario: a child defect aborts the siblings and the scope ends with that defect
    Given child A throwing the Error X and child B waiting on its signal
    When the scope is settled
    Then the outcome is `{ kind: 'defect', defect: X }` (the same instance)
    And B was aborted and had ended before the scope settled

  @DL-46
  Scenario: a defect wins over a failure and the failure is listed in errors
    Given child A failing with 'f' and child B throwing the Error X in the same turn
    When the scope is settled
    Then the outcome is `{ kind: 'defect', defect: X, errors: ['f'] }`

  @DL-46
  Scenario: two children that throw end the scope with one AggregateError
    Given children A and B throwing the Errors X1 and X2 in the same turn
    When the scope is settled
    Then the outcome kind is 'defect' and the defect is an AggregateError whose errors are X1 and X2 untouched

  @DL-46
  Scenario: a body that throws is a defect and its children are aborted and awaited
    Given a body that spawns a watcher child and then throws the Error X
    When the scope is settled
    Then the outcome is `{ kind: 'defect', defect: X }` and the child's abort was logged before it settled
    And the child saw X as its abort reason

  @DL-46
  Scenario: a body defect wins over an earlier child failure which is kept in errors
    Given a body that spawns a child failing with 'early', waits for its done, then throws the Error X
    When the scope is settled
    Then the outcome is `{ kind: 'defect', defect: X, errors: ['early'] }`

  @DL-46
  Scenario: a failure that already ended the scope wins over a later caller abort
    Given a body that spawns a child failing with 'boom' and a sibling whose abort cleanup waits at a gate
    When the controller aborts with 'halt' while the cleanup is pending and the gate then opens
    Then the outcome is `{ kind: 'failure', error: 'boom', errors: ['halt'] }`

  @DL-28
  Scenario Outline: s.signal aborts exactly when its trigger happens
    Given a scope handle and the trigger <trigger>
    When the trigger has not happened yet
    Then `s.signal.aborted` is false
    When it happens
    Then `s.signal.aborted` is true with the reason <reason>

    Examples:
      | trigger                                  | reason                  |
      | a child fails with 'f'                   | 'f'                     |
      | the caller aborts with 'halt'            | 'halt'                  |
      | the body calls `s.abort('stop')`         | 'stop'                  |

  # ------------------------------------------------------------------ caller abort

  @DL-28
  Scenario: caller abort while the scope waits aborts the children and ends aborted
    Given a controller and a scope whose body spawned two watcher children and returned, under onExit 'join'
    When the controller aborts with 'halt'
    Then the outcome is `{ kind: 'aborted', reason: 'halt' }`
    And both children logged their abort and had ended before it settled

  @DL-28
  Scenario: caller abort reaches the children with the caller's reason, once
    Given a body that registers an abort listener on the run signal, spawns a child that registers its own, and waits
    When the run is aborted with 'halt'
    Then each listener ran once and the child's signal reason is 'halt'

  @DL-28
  Scenario: s.abort aborts every child and resolves after their asynchronous cleanup
    Given three watcher children whose cleanup logs '<n>:cleanup end' after one microtask
    When the body runs `await s.abort('stop')`
    Then three 'cleanup end' entries were logged before it resolved
    And `s.size` is 0 and `s.signal.aborted` is true with reason 'stop'
    And the scope then ends ok when the body returns

  @DL-28
  Scenario: s.abort waits for a child whose cleanup waits on a gate that another child opens
    Given child A whose abort handler waits at a gate and then sets 'cleanup done', and child B whose abort handler opens that gate
    When the body runs `await s.abort('stop')`
    Then 'cleanup done' is set when `s.abort` resolves

  @DL-28
  Scenario: a caller signal that is already aborted means the body never runs
    Given a signal already aborted with 'gone'
    When the scope is run with it
    Then the run is aborted with 'gone' and the body was not called

  @DL-28
  Scenario: listeners on the caller's signal are removed when the scope ends
    Given a long-lived caller signal and its listener count
    When a scope with one child runs to its end, and again for a scope that is aborted through `task.abort`
    Then the listener count is back to its start value after each run

  # ------------------------------------------------------------------ shield

  @DL-28
  Scenario: shield around a scope lets its children finish when the caller aborts, then ends aborted
    Given a manual clock and `shield(scope(...))` whose child sleeps 100 ms and logs 'work done'
    When the controller aborts with 'halt' at 10 ms and the clock advances by 100 ms
    Then 'work done' is logged and the outcome is `{ kind: 'aborted', reason: 'halt' }` only after that

  @DL-28
  Scenario: a shielded child keeps running when aborted, then its done is aborted
    Given a manual clock and a child `shield(op that sleeps 50 ms and returns 'own result')`
    When `task.abort('halt')` is called at 10 ms and the clock advances by 50 ms
    Then the child completed its work and `done` resolves `{ kind: 'aborted', reason: 'halt' }`

  # ------------------------------------------------------------------ abandonAfter (DL-17)

  @DL-17 @DL-50
  Scenario: abandonAfter ends the scope with AbandonedWork naming the child that did not stop
    Given a manual clock and a stubborn child named 'stuck' next to a watcher child named 'tidy', under onExit 'abort' with abandonAfter 100
    When the body returns and the clock advances by 99 ms
    Then the run is still pending
    When the clock advances by 1 ms
    Then the outcome is a defect that is an AbandonedWork with `names` ['stuck'] and `ms` 100
    And the stubborn child is still running and may finish later without effect

  @DL-17 @DL-50
  Scenario: a child without an op name is listed by its spawn index
    Given an inline arrow function child spawned as the second child (index 1) that ignores its signal
    When abandonAfter passes
    Then the AbandonedWork `names` is ['1']

  @DL-17 @DL-50
  Scenario: several stubborn children are all listed, in spawn order
    Given stubborn children named 'a' and 'b' spawned in that order
    When abandonAfter passes
    Then `names` is ['a', 'b']

  @DL-17
  Scenario: the abandonAfter clock starts when the children are aborted, not when they are spawned
    Given a manual clock, abandonAfter 100 and a healthy child that finishes after 500 ms, under onExit 'join'
    When the clock advances by 500 ms
    Then the scope ends ok and no AbandonedWork was reported

  @DL-17
  Scenario: children that stop in time end the scope normally and the timer is cancelled
    Given a manual clock, abandonAfter 100 and a watcher child whose cleanup takes 50 ms of clock time
    When the body returns and the clock advances by 50 ms
    Then the run settles ok and the clock has no pending timer

  @DL-17 @DL-46
  Scenario: AbandonedWork wins over a failure which is kept in errors
    Given a stubborn child and a child failing with 'boom', abandonAfter 100
    When the scope is settled and the clock advances by 100 ms
    Then the outcome is a defect AbandonedWork with `errors` ['boom']

  @DL-17 @DL-46
  Scenario: an abandoned scope after a caller abort keeps the abort reason in errors
    Given a stubborn child, abandonAfter 100 and a controller
    When the controller aborts with 'halt' and the clock advances by 100 ms
    Then the outcome is a defect AbandonedWork with `errors` ['halt']

  @DL-17
  Scenario: without abandonAfter the scope waits for a stubborn child as long as it takes
    Given a manual clock and a stubborn child that is aborted by the body's exit
    When the clock advances by 1 000 000 ms
    Then the run is still pending
    When the child's gate opens
    Then the run settles ok

  @DL-17
  Scenario: AbandonedWork is a defect class carrying its facts
    When `new AbandonedWork({ names: ['a', 'b'], ms: 250 })` is built
    Then it is an Error with `name` 'AbandonedWork', `names` ['a', 'b'] and `ms` 250
    And its message names 'a', 'b' and the 250 ms

  # ------------------------------------------------------------------ invalid options

  @DL-28
  Scenario Outline: an unknown onExit is refused when the scope is built
    When `scope(body, { onExit: <value> })` is called
    Then it throws a RangeError and no body runs

    Examples:
      | value     |
      | 'detach'  |
      | ''        |
      | true      |

  @DL-17
  Scenario Outline: an abandonAfter that is not a positive finite number is refused when the scope is built
    When `scope(body, { abandonAfter: <value> })` is called
    Then it throws a RangeError

    Examples:
      | value     |
      | 0         |
      | -1        |
      | NaN       |
      | Infinity  |
      | '100'     |

  # ------------------------------------------------------------------ types

  @DL-28
  Scenario: the scope op carries the body's value, the declared errors and the deps
    Given the explicit form `scope<number, NotFound, { db: Db }>(...)` and a use inside an op that declares NotFound and `db`
    Then the scope's type is `Op<number, NotFound, { db: Db }>`
    And `s.spawn` accepts an op with errors within `NotFound` and deps within `db`
    And `s.spawn` refuses an op with an error `NotFound` does not declare
    When the op containing the scope runs and a child fails with a NotFound
    Then the typed failure reaches the caller as `{ kind: 'failure', error }`
```
