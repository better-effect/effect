---
'@better-effect/kernel': patch
'@better-effect/core': patch
---

`recover` handlers return a value only, and a handler that returns an op is a compile error at that handler. The handler of `orElse` and the `orElse` option of `timeout` return an op only. A function that a `recover` handler returns is now the value and is never run. `runReturned` is removed from the kernel internal entry.
