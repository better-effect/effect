---
'@better-effect/core': patch
---

`ctx.use` and `ctx.waitUntil` keep the attempt of the enclosing run, so a helper inside `retry` reads the current try.
An inner `retry` still counts its own tries from one.
Breaking: before, both started the child at attempt 1.
