---
'@better-effect/kernel': patch
---

Breaking: the kernel plumbing is no longer exported from the package root. `FailSignal`, `isFailSignal`, `invoke`, `runReturned`, the ending helpers (`reportEnding`, `endWith`, `combineEndings`, `withSink`), the clock and abort helpers (`checkMs`, `isAborted`, `resolveContext`, `NEVER_ABORTED_SIGNAL`), the join helpers (`JOIN_LIST`, `joinable`, `sinkOf`) and their types are now imported from `@better-effect/kernel/internal`.
