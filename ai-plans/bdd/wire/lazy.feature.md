# Feature: lazy (packages/wire, src/lazy.ts)

`lazy(build)` returns a handle: calling it returns a promise of the value.
- The first call starts the build, concurrent callers share the one in-flight build, the value is kept while the container is warm, and a rejected build is forgotten so the next call retries.
- A caller's `{ signal }` cancels only that caller's wait; the build continues (D-s2-15).
- `dispose()` (same as `[Symbol.asyncDispose]`) disposes the value if disposable, is idempotent; afterwards and while disposing, calls reject with an AbortError DOMException (message constant LAZY_DISPOSED_MESSAGE).
Leases, idle ttl, invalidate and preload are out of scope (D-s2-16); refresh is in lazy-refresh.feature.md.

@B-LayerRef-coreconc02-04 @upstream:Layer.test.ts:638
Scenario: build on first use, once, disposed with the handle
  Given `h = lazy(() => wire({ r: loggedResource }))` and no call yet
  Then the build has not run
  When two callers from two places await `h()`
  Then the log shows acquire1 once, and "release1" appears only after `h.dispose()`

@B-RcRef-coreconc03-06 @upstream:RcRef.test.ts:185
Scenario: callers during a pending build share the result
  Given a build gated on a deferred
  When two calls start before the build completes
  Then both resolve to the identical object, the build ran once, and disposing the handle disposes the value once without error

@B-ManagedRuntime-coreconc02-01 @upstream:ManagedRuntime.test.ts:6
Scenario: building once across several runs
  Given `getDeps = lazy(() => wire({ name: () => "test", probe: counting }))`
  When two ops run one after another with `run(op, await getDeps())`
  Then the build count is 1 (and still 1 after disposal) and the op reading `deps.name` resolves ok "test"

@B-LayerRef-coreconc02-01 @upstream:Layer.test.ts:489 @R3-B-05
Scenario: a failed build is retried by the next call
  Given a build that throws "transient" the first time and returns a live resource the second time
  When the first call rejects, then the caller calls again
  Then the first rejection is the identical thrown value, the second call builds again and the resource is live
  And after `h.dispose()` the resource is no longer live

@pr55
Scenario: composition root per warm container
  Given a module level `getDeps = lazy(() => wire<RouterDeps>({ config: () => routerConfigFromEnv(env), secrets: ..., ... }))`
  When invocation 1 runs with an invalid environment
  Then the handler rejects with the config error thrown by the factory
  And after the environment is fixed invocation 2 builds again and succeeds
  And invocations 3 and 4 reuse the same deps: a memo inside the deps keeps its cache, so the secret was fetched once

@B-RcRef-coreconc03-05 @upstream:RcRef.test.ts:161
Scenario: partial build then failure
  Given `lazy(() => wire({ a: loggedResource, b: () => { throw boom } }))`
  When the handle is called
  Then it rejects with boom, "a" was cleaned up exactly once, and the failure is not cached
  And the next call builds again
  And disposing the handle neither throws nor re-runs that cleanup

@B-LayerRef-coreconc02-02 @upstream:Layer.test.ts:557 @D-s2-15
Scenario: a waiter aborting does not cancel the build
  Given two callers sharing a pending build, caller 1 with a signal
  When caller 1's signal aborts mid-build
  Then only caller 1 rejects with its reason
  And the build continues and caller 2 and later callers receive the value, so nobody hangs

@s2-only
Scenario: a caller signal that is already aborted
  Given a signal aborted with reason R
  When `h({ signal })` is called before any build
  Then it rejects with R and no build starts

@B-RcRef-coreconc03-04 @upstream:RcRef.test.ts:116 @D-s2-15
Scenario: disposing during the first build
  Given a gated build, one starting caller and a second waiter
  When the handle is disposed while the build is pending
  Then the build's own signal aborts
  And when the build later resolves its value is disposed exactly once, before the waiters are released
  And both waiters reject with an AbortError DOMException, and every later call does too

@B-RcRef-coreconc03-03 @upstream:RcRef.test.ts:98
Scenario: no use after disposal
  Given a handle used once and then disposed
  When called again
  Then there is no rebuild, the call rejects with the AbortError, and the build ran once in total

@s2-only
Scenario: disposing twice and scoped ownership
  When `dispose()` is called twice, concurrently and in sequence
  Then the value is disposed once
  And `await using h = lazy(...)` after a first `await h()` disposes the value when the block ends

@B-Context-coreother02-04 @upstream:Context.test.ts:345
Scenario: a lazy default dependency
  Given `lazyDefault = lazy(() => makeExpensive())` and `wire({ clock: () => lazyDefault })`
  When the deps are built, copied by spreading, and then read through `await deps.clock()` in many ops
  Then makeExpensive ran exactly once, only at the first read; copying did not trigger it

@s2-only
Scenario: a plain value is not disposed
  Given a build returning a plain object without dispose methods
  When the handle is disposed
  Then the dispose resolves and nothing is called
