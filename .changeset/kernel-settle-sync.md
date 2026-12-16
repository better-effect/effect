---
'@better-effect/kernel': patch
---

The root entry adds `settleSync(call)`, the synchronous twin of `settle`. It runs a synchronous call and returns `ok` with the value, or `defect` with whatever the call threw. It never throws.
