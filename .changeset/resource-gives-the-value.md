---
'@better-effect/kernel': patch
'@better-effect/core': patch
'@better-effect/lint': patch
---

`await use(resource(open, close))` gives back the acquired value itself, and its release runs when the op that took it
ends. `Resource<T>` is removed. A resource used with no running op ends with the new defect `ResourceOutsideOp`, and a
resource value with a `then` member ends with the new defect `ThenableResource`.
Lint: `migrate-resources` writes `const name = await use(resource(...))` and reads `name` itself.
