---
'@better-effect/core': minor
'@better-effect/kernel': minor
---

`runMain` takes a `context` option. Every op of the program runs with it, so a `runHook` such as the one of `tracing()` is switched on once per process. The new type `MainContext` names the keys that it may set; `runMain` keeps its own `signal`, `shutdown`, `waitUntil` and `detachGraceMs`.
