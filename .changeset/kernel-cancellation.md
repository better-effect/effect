---
'@better-effect/kernel': patch
'@better-effect/wire': patch
'@better-effect/lint': patch
---

`@better-effect/kernel/internal` exports `cancellation()`, which returns a signal and a function that aborts it with a reason. `@better-effect/wire` makes its build signal with it and has the kernel as a runtime dependency; each of its exports has a doc block. The `kernel-boundary` message for `new AbortController()` names `cancellation()` as the fix.
