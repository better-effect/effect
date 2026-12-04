---
'@better-effect/lint': minor
---

`no-result-in-factory` now reports a `wire` factory that returns an op, which would be stored and never run; run it with `await use(op)` of the factory context.
