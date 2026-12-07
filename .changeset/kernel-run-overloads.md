---
'@better-effect/kernel': patch
---

`run` is now two overloads with no type assertion. No caller changes: `run(op)` still works for an op that needs no deps, and `deps` is still required for any other op.
