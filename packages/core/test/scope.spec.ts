/*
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

Unit tests are generated from this BDD description.
*/

/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unsafe-class-instance-assignment -- {} is the empty deps default; the type check deliberately hands the scope an op with an undeclared error */
import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { settle } from '../src/outcome.ts';
import { run } from '../src/run.ts';
import { ok } from '../src/result.ts';
import { AbandonedWork, scope } from '../src/scope.ts';
import { shield } from '../src/shield.ts';
import { NamedError } from '../src/named-error.ts';
import type { Result } from '../src/result.ts';
import type { Op, RunContext, Scope, Task } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import type { Deferred } from './support/deferred.ts';
import { expectType, typeOnly } from './support/expect-type.ts';
import { abortListenerCount } from './support/listeners.ts';
import { manualClock } from './support/manual-clock.ts';
import {
  early,
  failing,
  flushAll,
  returning,
  settledPlain,
  throwing,
  untilAborted,
} from './support/ops.ts';

// ---------------------------------------------------------------- fixtures

const thrownByChild = new Error('child-broke');

class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Unrelated extends NamedError('Unrelated')<{ why: string }> {}
interface Db {
  readonly query: (sql: string) => string;
}

/** Waits on its own signal, logs '<name>:aborted', optionally waits for `cleanup`, logs '<name>:cleanup end', rethrows. */
function watcher(name: string, log: string[], cleanup?: Promise<unknown>): Op<never> {
  return op(name)<never>(async (ctx) => {
    try {
      return await untilAborted(ctx.signal);
    } catch (thrown) {
      log.push(`${name}:aborted`);
      if (cleanup !== undefined) {
        await cleanup;
        log.push(`${name}:cleanup end`);
      }
      throw thrown;
    }
  });
}

/** Ignores its signal and ends ok after the gate. */
function stubborn(name: string, gate: Deferred<undefined>): Op<string> {
  return op(name)(async () => {
    await gate.promise;
    return 'late';
  });
}

/** Fails with `error` at once. */
function failingAs<E>(name: string, error: E): Op<never, E> {
  return op<{ errors: E }>(name)((ctx) => ctx.fail(error));
}

/** Records the abort reason it sees, then rethrows it. */
function reasonRecorder(name: string, reasons: unknown[]): Op<never> {
  return op(name)<never>(async (ctx) => {
    try {
      return await untilAborted(ctx.signal);
    } catch (thrown) {
      reasons.push(thrown);
      throw thrown;
    }
  });
}

/** Sleeps `ms` on the run's clock, then logs `entry`. */
function sleeper(name: string, ms: number, log: string[], entry: string): Op<string> {
  return op(name)(async (ctx) => {
    await ctx.sleep(ms);
    log.push(entry);
    return entry;
  });
}

/** Watches whether a promise has settled yet, without changing how it settles. */
function watch<T>(pending: Promise<T>): { readonly isDone: () => boolean } {
  let done = false;
  void pending.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  return { isDone: () => done };
}

/** Starts the settle of an op and lets it get going. */
async function started<A, E>(target: Op<A, E>, ctx?: RunContext) {
  const pending = early(settledPlain(target, ctx));
  await flushAll();
  return { pending, watcher: watch(pending) };
}

function abandonedOf(outcome: Result<unknown, unknown>): AbandonedWork {
  if (outcome.kind !== 'defect' || !(outcome.defect instanceof AbandonedWork)) {
    throw new Error(`expected an AbandonedWork defect, got ${outcome.kind}`);
  }
  return outcome.defect;
}

// ---------------------------------------------------------------- specs

describe('core/scope', () => {
  // ------------------------------------------------------------------ ending the children

  it("[DL-28] onExit 'join' waits for every child and does not abort them", async () => {
    const gate = deferred<undefined>();
    let abortedAfter: boolean | undefined;
    const child = op('child')(async (ctx) => {
      await gate.promise;
      abortedAfter = ctx.signal.aborted;
      return 'child';
    });
    const target = scope(
      (s) => {
        s.spawn(child);
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending, watcher } = await started(target);
    expect(watcher.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
    expect(abortedAfter).toBe(false);
  });

  it("[DL-28] onExit 'abort' aborts children when the body returns and waits for their cleanup", async () => {
    const log: string[] = [];
    const cleanup = deferred<undefined>();
    const target = scope(
      (s) => {
        s.spawn(watcher('w', log, cleanup.promise));
        return Promise.resolve(1);
      },
      { onExit: 'abort' },
    );
    const { pending, watcher: state } = await started(target);
    expect(log).toEqual(['w:aborted']);
    expect(state.isDone()).toBe(false);
    cleanup.resolve(undefined);
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
    expect(log).toEqual(['w:aborted', 'w:cleanup end']);
  });

  type Build = (body: (s: Scope<never, {}>) => Promise<number>) => Op<number>;
  const defaultForms: ReadonlyArray<readonly [string, Build]> = [
    ['scope(body)', (body) => scope(body)],
    ['scope(body, {})', (body) => scope(body, {})],
    ['scope(body, { abandonAfter: 1000 })', (body) => scope(body, { abandonAfter: 1000 })],
  ];
  for (const [form, build] of defaultForms) {
    it(`[DL-28] without onExit the default is abort (${form})`, async () => {
      const log: string[] = [];
      const target = build((s) => {
        s.spawn(watcher('w', log));
        return Promise.resolve(1);
      });
      expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
      expect(log).toEqual(['w:aborted']);
    });
  }

  it("[DL-28] a scope with no children ends at once with the body's value", async () => {
    const clock = manualClock();
    const target = scope(() => Promise.resolve('done'), { onExit: 'join' });
    expect(await settledPlain(target, { clock })).toEqual({
      kind: 'ok',
      value: 'done',
    });
    expect(clock.pending()).toBe(0);
  });

  it('[DL-28] four children sleeping 1000 ms are joined when the body returns', async () => {
    const log: string[] = [];
    const clock = manualClock();
    const target = scope(
      (s) => {
        for (let i = 0; i < 4; i += 1) {
          s.spawn(sleeper(`sleeper${String(i)}`, 1000, log, 'done'));
        }
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending, watcher: state } = await started(target, { clock });
    await clock.advance(500);
    expect(state.isDone()).toBe(false);
    expect(log).toEqual([]);
    await clock.advance(500);
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
    expect(log).toEqual(['done', 'done', 'done', 'done']);
  });

  it('[DL-28] an inner scope is not delayed by a child of an outer scope', async () => {
    const log: string[] = [];
    let innerResult: Result<number, never> | undefined;
    let sizeAtInner: number | undefined;
    const outer = scope(
      async (s) => {
        s.spawn(watcher('outer-child', log));
        innerResult = await run(scope(() => Promise.resolve(1), { onExit: 'join' }));
        sizeAtInner = s.size;
        return 'outer';
      },
      { onExit: 'abort' },
    );
    expect(await settledPlain(outer)).toEqual({ kind: 'ok', value: 'outer' });
    expect(innerResult).toEqual({ kind: 'ok', value: 1 });
    expect(sizeAtInner).toBe(1);
  });

  it('[DL-28] a resource declared inside the body is disposed when the body returns, before children are ended', async () => {
    const log: string[] = [];
    const clock = manualClock();
    const target = scope(
      async (s) => {
        await using guard = {
          label: 'resource',
          [Symbol.asyncDispose]: (): Promise<void> => {
            log.push('resource disposed');
            return Promise.resolve();
          },
        };
        s.spawn(sleeper('late', 100, log, 'child done'));
        expect(guard.label).toBe('resource');
        return 1;
      },
      { onExit: 'join' },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(100);
    await pending;
    expect(log).toEqual(['resource disposed', 'child done']);
  });

  it('[DL-28] a resource acquired outside the scope is disposed after every child has ended', async () => {
    const log: string[] = [];
    const host = op('host')(async (ctx) => {
      await using guard = {
        label: 'resource',
        [Symbol.asyncDispose]: (): Promise<void> => {
          log.push('resource disposed');
          return Promise.resolve();
        },
      };
      const value = await ctx.use(
        scope(
          (s) => {
            s.spawn(watcher('child', log));
            return Promise.resolve(1);
          },
          { onExit: 'abort' },
        ),
      );
      expect(guard.label).toBe('resource');
      return value;
    });
    expect(await settledPlain(host)).toEqual({ kind: 'ok', value: 1 });
    expect(log).toEqual(['child:aborted', 'resource disposed']);
  });

  it("[DL-28] deps and clock of the scope's run reach every child", async () => {
    const clock = manualClock(500);
    const child = op<{ deps: { tag: string } }>('reader')((ctx) =>
      Promise.resolve([ctx.deps.tag, ctx.now()] as const),
    );
    const target = scope<Result<readonly [string, number], never>, never, { tag: string }>(
      (s) => s.spawn(child).done,
    );
    const outcome = await run(settle(target), { tag: 'T' }, { clock });
    expect(outcome).toEqual({
      kind: 'ok',
      value: { kind: 'ok', value: { kind: 'ok', value: ['T', 500] } },
    });
  });

  // ------------------------------------------------------------------ size and the handle

  it('[DL-28] s.size counts running children and goes back to 0', async () => {
    const gateA = deferred<undefined>();
    const gateB = deferred<undefined>();
    const sizes: number[] = [];
    const target = scope(
      async (s) => {
        const a = s.spawn(stubborn('a', gateA));
        const b = s.spawn(stubborn('b', gateB));
        sizes.push(s.size);
        gateA.resolve(undefined);
        await a.done;
        sizes.push(s.size);
        gateB.resolve(undefined);
        await b.done;
        sizes.push(s.size);
        return 1;
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
    expect(sizes).toEqual([2, 1, 0]);
  });

  const endings: ReadonlyArray<{
    readonly name: string;
    readonly child: () => Op<unknown, unknown>;
    readonly abort: boolean;
    readonly expected: Result<unknown, unknown>;
  }> = [
    {
      name: "returning 'v'",
      child: () => returning('v'),
      abort: false,
      expected: { kind: 'ok', value: 'v' },
    },
    {
      name: "failing with 'e'",
      child: () => failing('e'),
      abort: false,
      expected: { kind: 'failure', error: 'e' },
    },
    {
      name: 'throwing an Error',
      child: () => throwing(thrownByChild),
      abort: false,
      expected: { kind: 'defect', defect: thrownByChild },
    },
    {
      name: "being aborted by task.abort('r')",
      child: () => watcher('w', []),
      abort: true,
      expected: { kind: 'aborted', reason: 'r' },
    },
  ];
  for (const row of endings) {
    it(`[DL-28] a finished child is forgotten at once: ${row.name}`, async () => {
      let outcome: Result<unknown, unknown> | undefined;
      let size: number | undefined;
      const target = scope<number, unknown>(async (s) => {
        const task = s.spawn(row.child());
        if (row.abort) {
          task.abort('r');
        }
        outcome = await task.done;
        size = s.size;
        return 1;
      });
      await settledPlain(target);
      expect(outcome).toEqual(row.expected);
      expect(size).toBe(0);
    });
  }

  it('[DL-28] any number of waiters can await done and it never rejects', async () => {
    const gate = deferred<undefined>();
    const slow = op('slow')(async () => {
      await gate.promise;
      return 42;
    });
    let waiters: readonly Result<number, never>[] = [];
    const first = scope(
      async (s) => {
        const task = s.spawn(slow);
        const one = task.done;
        const two = task.done;
        gate.resolve(undefined);
        waiters = await Promise.all([one, two]);
        return 1;
      },
      { onExit: 'join' },
    );
    await settledPlain(first);
    expect(waiters).toEqual([
      { kind: 'ok', value: 42 },
      { kind: 'ok', value: 42 },
    ]);
    let failed: Result<never, string> | undefined;
    const second = scope<number, string>(async (s) => {
      failed = await s.spawn(failingAs('bad-child', 'bad')).done;
      return 1;
    });
    await settledPlain(second);
    expect(failed).toEqual({ kind: 'failure', error: 'bad' });
  });

  // ------------------------------------------------------------------ spawn

  it('[DL-28] spawn runs the child body synchronously up to its first await', async () => {
    const log: string[] = [];
    const gate = deferred<undefined>();
    const child = op('child')(async () => {
      log.push('first');
      await gate.promise;
      log.push('second');
      return 7;
    });
    let task: Task<number, never> | undefined;
    const target = scope(
      (s) => {
        task = s.spawn(child);
        log.push('after spawn');
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending } = await started(target);
    expect(log).toEqual(['first', 'after spawn']);
    gate.resolve(undefined);
    await pending;
    expect(log).toEqual(['first', 'after spawn', 'second']);
    expect(await task?.done).toEqual({ kind: 'ok', value: 7 });
  });

  it('[DL-28] spawning into a closed scope runs nothing and done resolves aborted', async () => {
    const log: string[] = [];
    let leaked: Scope<never, {}> | undefined;
    const target = scope((s) => {
      leaked = s;
      return Promise.resolve(1);
    });
    await settledPlain(target);
    const task = leaked?.spawn(
      op('ran')(() => {
        log.push('ran');
        return Promise.resolve(1);
      }),
    );
    const outcome = await task?.done;
    expect(log).toEqual([]);
    expect(outcome?.kind).toBe('aborted');
    const reason = outcome?.kind === 'aborted' ? outcome.reason : undefined;
    expect(reason).toBeInstanceOf(DOMException);
    expect(reason instanceof DOMException ? reason.name : '').toBe('AbortError');
  });

  it('[DL-28] a child whose own signal is already aborted never starts its body', async () => {
    const log: string[] = [];
    const own = new AbortController();
    own.abort('pre');
    let outcome: Result<number, never> | undefined;
    const target = scope(async (s) => {
      outcome = await s.spawn(
        op('never-runs')(() => {
          log.push('ran');
          return Promise.resolve(1);
        }),
        { signal: own.signal },
      ).done;
      return 1;
    });
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
    expect(log).toEqual([]);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'pre' });
  });

  it('[DL-28] a child that aborts the caller while it starts is still owned and waited for', async () => {
    const log: string[] = [];
    const gate = deferred<undefined>();
    const controller = new AbortController();
    const starter = op('starter')<never>(async (ctx) => {
      controller.abort('halt');
      try {
        return await untilAborted(ctx.signal);
      } catch (thrown) {
        await gate.promise;
        log.push('child cleanup');
        throw thrown;
      }
    });
    const target = scope((s) => {
      s.spawn(starter);
      return Promise.resolve(1);
    });
    const { pending, watcher: state } = await started(target, {
      signal: controller.signal,
    });
    expect(state.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
    expect(log).toEqual(['child cleanup']);
  });

  it('[DL-28] spawning with a key held by a running child aborts that child first', async () => {
    const gate = deferred<undefined>();
    let first: AbortSignal | undefined;
    let firstAbortedWhenSecondStarts: boolean | undefined;
    const holder = op('holder')<never>((ctx) => {
      first = ctx.signal;
      return untilAborted(ctx.signal);
    });
    const taker = op('taker')(async () => {
      firstAbortedWhenSecondStarts = first?.aborted;
      await gate.promise;
      return 'taken';
    });
    let afterFirst: Result<never, never> | undefined;
    let size: number | undefined;
    const target = scope(
      async (s) => {
        const a = s.spawn(holder, { key: 'slot' });
        s.spawn(taker, { key: 'slot' });
        afterFirst = await a.done;
        size = s.size;
        gate.resolve(undefined);
        return 1;
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
    expect(firstAbortedWhenSecondStarts).toBe(true);
    expect(afterFirst?.kind).toBe('aborted');
    expect(size).toBe(1);
  });

  // ------------------------------------------------------------------ own aborts do not fail the scope

  it('[DL-28] aborting a child through its spawn signal does not fail the scope', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const mine = new AbortController();
    let outcome: Result<never, never> | undefined;
    let scopeAborted: boolean | undefined;
    const target = scope(
      async (s) => {
        const a = s.spawn(watcher('a', log), { signal: mine.signal });
        s.spawn(stubborn('b', gate));
        mine.abort('mine');
        outcome = await a.done;
        scopeAborted = s.signal.aborted;
        gate.resolve(undefined);
        return 1;
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
    expect(outcome).toEqual({ kind: 'aborted', reason: 'mine' });
    expect(scopeAborted).toBe(false);
  });

  it('[DL-28] task.abort(reason) ends only that child', async () => {
    const log: string[] = [];
    let outcome: Result<never, never> | undefined;
    let sizeAfter: number | undefined;
    let scopeAborted: boolean | undefined;
    const target = scope(
      async (s) => {
        const a = s.spawn(watcher('a', log));
        s.spawn(watcher('b', log));
        a.abort('only-a');
        outcome = await a.done;
        sizeAfter = s.size;
        scopeAborted = s.signal.aborted;
        return 1;
      },
      { onExit: 'abort' },
    );
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
    expect(outcome).toEqual({ kind: 'aborted', reason: 'only-a' });
    expect(sizeAfter).toBe(1);
    expect(scopeAborted).toBe(false);
    expect(log).toEqual(['a:aborted', 'b:aborted']);
  });

  it('[DL-28] aborting a child with asynchronous cleanup: cleanup runs once and ends before the parent resumes', async () => {
    const log: string[] = [];
    const child = op('child')<never>(async (ctx) => {
      log.push('acquired');
      try {
        return await untilAborted(ctx.signal);
      } catch (thrown) {
        log.push('cleanup start');
        await Promise.resolve();
        log.push('cleanup end');
        throw thrown;
      }
    });
    let outcome: Result<never, never> | undefined;
    const target = scope(async (s) => {
      const task = s.spawn(child);
      task.abort('x');
      outcome = await task.done;
      log.push('parent resumed');
      return 1;
    });
    await settledPlain(target);
    expect(log).toEqual(['acquired', 'cleanup start', 'cleanup end', 'parent resumed']);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'x' });
  });

  // ------------------------------------------------------------------ fail-fast

  it('[DL-28] a child failure aborts the siblings and the scope ends with that failure', async () => {
    const reasons: unknown[] = [];
    const target = scope<number, string>(async (s) => {
      s.spawn(reasonRecorder('a', reasons));
      await s.spawn(failingAs('b', 'fail')).done;
      return 1;
    });
    const outcome = await settledPlain(target);
    expect(outcome).toEqual({ kind: 'failure', error: 'fail' });
    expect('errors' in outcome).toBe(false);
    expect(reasons).toEqual(['fail']);
  });

  it('[DL-46] a later failure of a sibling is listed in errors behind the first', async () => {
    const gate = deferred<undefined>();
    const later = op<{ errors: string }>('later')(async (ctx) => {
      await gate.promise;
      return ctx.fail('second');
    });
    const target = scope<number, string>((s) => {
      s.spawn(failingAs('first', 'first'));
      s.spawn(later);
      return Promise.resolve(1);
    });
    const { pending, watcher: state } = await started(target);
    expect(state.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toEqual({
      kind: 'failure',
      error: 'first',
      errors: ['second'],
    });
  });

  it('[DL-28][DL-46] a child defect aborts the siblings and the scope ends with that defect', async () => {
    const failure = new Error('X');
    const log: string[] = [];
    const target = scope((s) => {
      s.spawn(throwing(failure));
      s.spawn(watcher('b', log));
      return Promise.resolve(1);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind === 'defect' && outcome.defect === failure).toBe(true);
    expect(log).toEqual(['b:aborted']);
  });

  it('[DL-46] a defect wins over a failure and the failure is listed in errors', async () => {
    const failure = new Error('X');
    const target = scope<number, string>((s) => {
      s.spawn(failingAs('f', 'f'));
      s.spawn(throwing(failure));
      return Promise.resolve(1);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind === 'defect' && outcome.defect === failure).toBe(true);
    expect(outcome).toMatchObject({ errors: ['f'] });
  });

  it('[DL-46] two children that throw end the scope with one AggregateError', async () => {
    const first = new Error('X1');
    const second = new Error('X2');
    const target = scope((s) => {
      s.spawn(throwing(first));
      s.spawn(throwing(second));
      return Promise.resolve(1);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    const defect = outcome.kind === 'defect' ? outcome.defect : undefined;
    expect(defect).toBeInstanceOf(AggregateError);
    const members = defect instanceof AggregateError ? (defect.errors as unknown[]) : [];
    expect(members).toHaveLength(2);
    expect(members[0]).toBe(first);
    expect(members[1]).toBe(second);
  });

  it('[DL-46] a body that throws is a defect and its children are aborted and awaited', async () => {
    const thrown = new Error('body-broke');
    const log: string[] = [];
    const reasons: unknown[] = [];
    const target = scope((s) => {
      s.spawn(watcher('child', log));
      s.spawn(reasonRecorder('recorder', reasons));
      return Promise.reject(thrown);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind === 'defect' && outcome.defect === thrown).toBe(true);
    expect(log).toEqual(['child:aborted']);
    expect(reasons).toEqual([thrown]);
  });

  it('[DL-46] a body defect wins over an earlier child failure which is kept in errors', async () => {
    const thrown = new Error('X');
    const target = scope<number, string>(async (s) => {
      await s.spawn(failingAs('early', 'early')).done;
      throw thrown;
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind === 'defect' && outcome.defect === thrown).toBe(true);
    expect(outcome).toMatchObject({ errors: ['early'] });
  });

  it('[DL-46] a failure that already ended the scope wins over a later caller abort', async () => {
    const log: string[] = [];
    const cleanup = deferred<undefined>();
    const controller = new AbortController();
    const target = scope<number, string>(
      (s) => {
        s.spawn(watcher('slow', log, cleanup.promise));
        s.spawn(failingAs('boom', 'boom'));
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending, watcher: state } = await started(target, {
      signal: controller.signal,
    });
    expect(log).toEqual(['slow:aborted']);
    controller.abort('halt');
    await flushAll();
    expect(state.isDone()).toBe(false);
    cleanup.resolve(undefined);
    expect(await pending).toEqual({
      kind: 'failure',
      error: 'boom',
      errors: ['halt'],
    });
  });

  const signalTriggers: ReadonlyArray<readonly [string, unknown]> = [
    ["a child fails with 'f'", 'f'],
    ["the caller aborts with 'halt'", 'halt'],
    ["the body calls s.abort('stop')", 'stop'],
  ];
  for (const [trigger, reason] of signalTriggers) {
    it(`[DL-28] s.signal aborts exactly when its trigger happens: ${trigger}`, async () => {
      const controller = new AbortController();
      let before: boolean | undefined;
      let after: boolean | undefined;
      let seen: unknown;
      const target = scope<number, string>(async (s) => {
        before = s.signal.aborted;
        if (reason === 'f') {
          await s.spawn(failingAs('f', 'f')).done;
        } else if (reason === 'halt') {
          controller.abort('halt');
        } else {
          await s.abort('stop');
        }
        after = s.signal.aborted;
        seen = s.signal.reason;
        return 1;
      });
      await settledPlain(target, { signal: controller.signal });
      expect(before).toBe(false);
      expect(after).toBe(true);
      expect(seen).toBe(reason);
    });
  }

  // ------------------------------------------------------------------ caller abort

  it('[DL-28] caller abort while the scope waits aborts the children and ends aborted', async () => {
    const log: string[] = [];
    const controller = new AbortController();
    const target = scope(
      (s) => {
        s.spawn(watcher('a', log));
        s.spawn(watcher('b', log));
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending, watcher: state } = await started(target, {
      signal: controller.signal,
    });
    expect(state.isDone()).toBe(false);
    controller.abort('halt');
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
    expect(log).toEqual(['a:aborted', 'b:aborted']);
  });

  it("[DL-28] caller abort reaches the children with the caller's reason, once", async () => {
    const controller = new AbortController();
    let parentCalls = 0;
    let childCalls = 0;
    let childReason: unknown;
    controller.signal.addEventListener('abort', () => {
      parentCalls += 1;
    });
    const child = op('child')<never>((ctx) => {
      ctx.signal.addEventListener('abort', () => {
        childCalls += 1;
        childReason = ctx.signal.reason;
      });
      return untilAborted(ctx.signal);
    });
    const target = scope(
      (s) => {
        s.spawn(child);
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending } = await started(target, { signal: controller.signal });
    controller.abort('halt');
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
    expect([parentCalls, childCalls, childReason]).toEqual([1, 1, 'halt']);
  });

  it('[DL-28] s.abort aborts every child and resolves after their asynchronous cleanup', async () => {
    const log: string[] = [];
    let snapshot: string[] = [];
    let size: number | undefined;
    let reason: unknown;
    const target = scope(async (s) => {
      for (const name of ['1', '2', '3']) {
        s.spawn(watcher(name, log, Promise.resolve()));
      }
      await s.abort('stop');
      snapshot = [...log];
      size = s.size;
      reason = s.signal.reason;
      return 5;
    });
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 5 });
    expect(snapshot.filter((entry) => entry.endsWith(':cleanup end'))).toHaveLength(3);
    expect(size).toBe(0);
    expect(reason).toBe('stop');
  });

  it('[DL-28] s.abort waits for a child whose cleanup waits on a gate that another child opens', async () => {
    const gate = deferred<undefined>();
    let cleanupDone = false;
    let seenWhenResolved: boolean | undefined;
    const slow = op('slow')<never>(async (ctx) => {
      try {
        return await untilAborted(ctx.signal);
      } catch (thrown) {
        await gate.promise;
        cleanupDone = true;
        throw thrown;
      }
    });
    const opener = op('opener')<never>(async (ctx) => {
      try {
        return await untilAborted(ctx.signal);
      } catch (thrown) {
        gate.resolve(undefined);
        throw thrown;
      }
    });
    const target = scope(async (s) => {
      s.spawn(slow);
      s.spawn(opener);
      await s.abort('stop');
      seenWhenResolved = cleanupDone;
      return 1;
    });
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
    expect(seenWhenResolved).toBe(true);
  });

  it('[DL-28] a caller signal that is already aborted means the body never runs', async () => {
    const controller = new AbortController();
    controller.abort('gone');
    let called = false;
    const target = scope(() => {
      called = true;
      return Promise.resolve(1);
    });
    expect(await settledPlain(target, { signal: controller.signal })).toEqual({
      kind: 'aborted',
      reason: 'gone',
    });
    expect(called).toBe(false);
  });

  it("[DL-28] listeners on the caller's signal are removed when the scope ends", async () => {
    const controller = new AbortController();
    const start = abortListenerCount(controller.signal);
    const plain = scope((s) => {
      s.spawn(returning(1));
      return Promise.resolve(1);
    });
    await settledPlain(plain, { signal: controller.signal });
    expect(abortListenerCount(controller.signal)).toBe(start);
    const aborting = scope(async (s) => {
      const task = s.spawn(watcher('w', []));
      task.abort('x');
      await task.done;
      return 1;
    });
    await settledPlain(aborting, { signal: controller.signal });
    expect(abortListenerCount(controller.signal)).toBe(start);
  });

  // ------------------------------------------------------------------ shield

  it('[DL-28] shield around a scope lets its children finish when the caller aborts, then ends aborted', async () => {
    const log: string[] = [];
    const clock = manualClock();
    const controller = new AbortController();
    const target = shield(
      scope(
        (s) => {
          s.spawn(sleeper('work', 100, log, 'work done'));
          return Promise.resolve(1);
        },
        { onExit: 'join' },
      ),
    );
    const { pending, watcher: state } = await started(target, {
      signal: controller.signal,
      clock,
    });
    await clock.advance(10);
    controller.abort('halt');
    await clock.advance(50);
    expect(state.isDone()).toBe(false);
    await clock.advance(50);
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
    expect(log).toEqual(['work done']);
  });

  it('[DL-28] a shielded child keeps running when aborted, then its done is aborted', async () => {
    const log: string[] = [];
    const clock = manualClock();
    let outcome: Result<string, never> | undefined;
    const target = scope(async (s) => {
      const task = s.spawn(shield(sleeper('own', 50, log, 'own done')));
      await clock.advance(10);
      task.abort('halt');
      await clock.advance(50);
      outcome = await task.done;
      return 1;
    });
    await settledPlain(target, { clock });
    expect(log).toEqual(['own done']);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  // ------------------------------------------------------------------ abandonAfter

  it('[DL-17][DL-50] abandonAfter ends the scope with AbandonedWork naming the child that did not stop', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const clock = manualClock();
    const target = scope(
      (s) => {
        s.spawn(stubborn('stuck', gate));
        s.spawn(watcher('tidy', log));
        return Promise.resolve(1);
      },
      { onExit: 'abort', abandonAfter: 100 },
    );
    const { pending, watcher: state } = await started(target, { clock });
    await clock.advance(99);
    expect(state.isDone()).toBe(false);
    await clock.advance(1);
    const abandoned = abandonedOf(await pending);
    expect(abandoned.names).toEqual(['stuck']);
    expect(abandoned.ms).toBe(100);
    gate.resolve(undefined);
    await flushAll();
  });

  it('[DL-17][DL-50] a child without an op name is listed by its spawn index', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const target = scope(
      (s) => {
        s.spawn(watcher('tidy', []));
        s.spawn(() => gate.promise.then(() => ok(1)));
        return Promise.resolve(1);
      },
      { abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(100);
    expect(abandonedOf(await pending).names).toEqual(['1']);
    gate.resolve(undefined);
  });

  it('[DL-17][DL-50] several stubborn children are all listed, in spawn order', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const target = scope(
      (s) => {
        s.spawn(stubborn('a', gate));
        s.spawn(stubborn('b', gate));
        return Promise.resolve(1);
      },
      { abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(100);
    expect(abandonedOf(await pending).names).toEqual(['a', 'b']);
    gate.resolve(undefined);
  });

  it('[DL-17] the abandonAfter clock starts when the children are aborted, not when they are spawned', async () => {
    const log: string[] = [];
    const clock = manualClock();
    const target = scope(
      (s) => {
        s.spawn(sleeper('healthy', 500, log, 'healthy done'));
        return Promise.resolve(1);
      },
      { onExit: 'join', abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(500);
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
    expect(log).toEqual(['healthy done']);
  });

  it('[DL-17] children that stop in time end the scope normally and the timer is cancelled', async () => {
    const clock = manualClock();
    const slowCleanup = op('slow-cleanup')<never>(async (ctx) => {
      try {
        return await untilAborted(ctx.signal);
      } catch (thrown) {
        await ctx.sleep(50, { signal: null });
        throw thrown;
      }
    });
    const target = scope(
      (s) => {
        s.spawn(slowCleanup);
        return Promise.resolve(1);
      },
      { onExit: 'abort', abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(50);
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
    expect(clock.pending()).toBe(0);
  });

  it('[DL-17][DL-46] AbandonedWork wins over a failure which is kept in errors', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const target = scope<number, string>(
      (s) => {
        s.spawn(stubborn('stuck', gate));
        s.spawn(failingAs('boom', 'boom'));
        return Promise.resolve(1);
      },
      { abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(100);
    const outcome = await pending;
    expect(abandonedOf(outcome).names).toEqual(['stuck']);
    expect(outcome).toMatchObject({ errors: ['boom'] });
    gate.resolve(undefined);
  });

  it('[DL-17][DL-46] an abandoned scope after a caller abort keeps the abort reason in errors', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const controller = new AbortController();
    const target = scope(
      (s) => {
        s.spawn(stubborn('stuck', gate));
        return Promise.resolve(1);
      },
      { onExit: 'join', abandonAfter: 100 },
    );
    const { pending } = await started(target, {
      clock,
      signal: controller.signal,
    });
    controller.abort('halt');
    await clock.advance(100);
    const outcome = await pending;
    expect(abandonedOf(outcome).names).toEqual(['stuck']);
    expect(outcome).toMatchObject({ errors: ['halt'] });
    gate.resolve(undefined);
  });

  it('[DL-17] without abandonAfter the scope waits for a stubborn child as long as it takes', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const target = scope((s) => {
      s.spawn(stubborn('stuck', gate));
      return Promise.resolve(1);
    });
    const { pending, watcher: state } = await started(target, { clock });
    await clock.advance(1_000_000);
    expect(state.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-17] AbandonedWork is a defect class carrying its facts', () => {
    const abandoned = new AbandonedWork({ names: ['a', 'b'], ms: 250 });
    expect(abandoned).toBeInstanceOf(Error);
    expect(abandoned.name).toBe('AbandonedWork');
    expect(abandoned.names).toEqual(['a', 'b']);
    expect(abandoned.ms).toBe(250);
    expect(abandoned.message).toContain('a');
    expect(abandoned.message).toContain('b');
    expect(abandoned.message).toContain('250');
  });

  // ------------------------------------------------------------------ invalid options

  for (const value of ['detach', '', true]) {
    it(`[DL-28] an unknown onExit is refused when the scope is built: ${String(value)}`, () => {
      let called = false;
      expect(() =>
        scope(
          () => {
            called = true;
            return Promise.resolve(1);
          },
          { onExit: value as 'abort' },
        ),
      ).toThrow(RangeError);
      expect(called).toBe(false);
    });
  }

  for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, '100']) {
    it(`[DL-17] an abandonAfter that is not a positive finite number is refused when the scope is built: ${String(value)}`, () => {
      expect(() => scope(() => Promise.resolve(1), { abandonAfter: value as number })).toThrow(
        RangeError,
      );
    });
  }

  // ------------------------------------------------------------------ types

  it('[DL-28] the scope op carries the body value, the declared errors and the deps', async () => {
    typeOnly(() => {
      const explicit = scope<number, NotFound, { db: Db }>(() => Promise.resolve(1));
      expectType<Op<number, NotFound, { db: Db }>>()(explicit);
      scope<number, NotFound, { db: Db }>((s) => {
        const inside = op<{ errors: NotFound; deps: { db: Db } }>('inside')(() =>
          Promise.resolve('x'),
        );
        expectType<Task<string, NotFound>>()(s.spawn(inside));
        const other = op<{ errors: Unrelated }>('other')(() => Promise.resolve('x'));
        // @ts-expect-error the scope does not declare this error
        s.spawn(other);
        return Promise.resolve(1);
      });
    });
    const missing = new NotFound({ id: '1' });
    const child = op<{ errors: NotFound }>('child')((ctx) => ctx.fail(missing));
    const host = op<{ errors: NotFound }>('host')((ctx) =>
      ctx.use(
        scope<number, NotFound>(async (s) => {
          await s.spawn(child).done;
          return 1;
        }),
      ),
    );
    expect(await settledPlain(host)).toEqual({
      kind: 'failure',
      error: missing,
    });
  });
});
