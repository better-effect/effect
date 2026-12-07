# Feature: lazy refresh (packages/wire, src/lazy.ts)

`h.refresh()` runs the build again and, only if it succeeds, installs the new value and then disposes the replaced one exactly once.
- A failed refresh keeps the last good value and rejects with the failure.
- Concurrent refreshes share one build; plain calls during a refresh get the old value (D-s2-17).
- Refresh before any build is a first build. After or during disposal, refresh rejects with the AbortError and disposes a late value.
- If the old value's disposer throws, refresh rejects with that error but the replacement stays installed.
Periodic refresh is `repeat` and is not tested here.

@B-ScopedRef-coreconc04-01 @upstream:ScopedRef.test.ts:7
Scenario: refresh swaps in the next build
  Given `h = lazy(() => readTarget())` where the target value is a mutable counter that increments per build
  When `await h.refresh()` is called once, then twice in a row
  Then `await h()` returns build 1's value after the first, and build 2's after the second

@B-Resource-coreother04-01 @upstream:Resource.test.ts:18
Scenario: refreshing a flags snapshot
  Given `flags = lazy(() => fetchFlags())` over a changeable source
  When the first read returns the first value, the source is changed, `await flags.refresh()` is called, and read again
  Then the last read returns the new value

@B-ScopedRef-coreconc04-02 @upstream:ScopedRef.test.ts:26
Scenario: each replaced value is disposed once
  Given disposable values built by the handle
  When refreshed n = 2 times and then, in a separate run, n = 3 times (the first refresh is the first build)
  Then n values were built, n - 1 were disposed, each exactly once, and the current one is live

@B-Resource-coreother04-03 @upstream:Resource.test.ts:32 @D-s2-17
Scenario: the old value is disposed after the new one is installed
  Given a log recording "install 2" and "dispose 1"
  When refreshed
  Then "install 2" precedes "dispose 1", and value 2 is not disposed

@B-ScopedRef-coreconc04-03 @upstream:ScopedRef.test.ts:56
Scenario: ownership by a block
  Given `await using h = lazy(...)` refreshed 3 times
  When the block exits
  Then 3 values were built (the first refresh is the first build) and all 3 are disposed

@B-ScopedRef-coreconc04-04 @upstream:ScopedRef.test.ts:75
Scenario: LIFO order with neighbours
  Given an owner `AsyncDisposableStack` that holds the handle, then a later cleanup that reads `await h()` and logs it
  When the handle is refreshed from build 1 to build 2 and the stack is disposed
  Then the log is "dispose 1", "read 2", "dispose 2"

@B-ScopedRef-coreconc04-05 @upstream:ScopedRef.test.ts:90
Scenario: failing refresh keeps the old value
  Given value 1 installed and a build that now throws "boom"
  When refresh is called
  Then it rejects with the identical "boom", value 1 was not disposed, and `await h()` is still 1

@B-Resource-coreother04-06 @upstream:Resource.test.ts:75
Scenario: recipe with a failing refresh in between
  Given values 0, then a good refresh to 1, then a failing refresh caught by the caller, then a good refresh to 2
  When read after each step
  Then the reads are 0, 1, 1, 2

@B-ScopedRef-coreconc04-06 @upstream:ScopedRef.test.ts:105 @D-s2-17
Scenario: old disposer throws
  Given the installed value's disposer throws "old-dispose-defect"
  When refreshed
  Then refresh rejects with that error, the old disposer ran once, the replacement is installed, and later the owner disposes the replacement once and completes cleanly

@B-ScopedRef-coreconc04-07 @upstream:ScopedRef.test.ts:137
Scenario: refresh in flight when the handle is disposed
  Given a refresh build blocked on a gate
  When the handle is disposed and the gate opens
  Then the late value is disposed exactly once and never installed (released list is [1])
  And the refresh rejects with the AbortError

@s2-only @D-s2-17
Scenario: concurrent refreshes share one build
  When two refreshes start together
  Then one build ran and both resolve with the same new value

@s2-only
Scenario: refresh as first build
  When `refresh()` is called before any plain call
  Then it builds, and a later `h()` reuses that value (build count 1)

@s2-only @D-s2-17
Scenario: plain calls during a refresh get the old value
  Given a refresh gated mid-build
  When `h()` is called
  Then it resolves immediately with the current old value
