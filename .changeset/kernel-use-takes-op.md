---
'@better-effect/kernel': patch
'@better-effect/core': patch
---

`UseArg` is removed, and `use(sub)` takes `Op<A, E, R>`. Breaking: an error or a dep that the parent op does not declare is now the plain TypeScript error on the `use` call. Breaking: a `fail` that belongs to another op ends the op that throws it as a defect (`TypeError`, with the error as its `cause`) and names both ops. `FailSignal` takes a type parameter and has the member `opName`.
