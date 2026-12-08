---
'@better-effect/kernel': patch
'@better-effect/core': patch
'@better-effect/schedule': patch
---

`panic(thrown)` is the one function that throws. Core exports it again. `unreachable` now throws an `UnreachableError` with the same message as before. The argument checks of `airlock`, `scope`, `runMain`, the fake clock, `retry`, `all`, `race` and `any` call `panic` and no longer use `unwrap` in an `airlocks/` file. Their messages are unchanged.
