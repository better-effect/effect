---
'@better-effect/kernel': patch
'@better-effect/core': patch
---

`runMain` reads its options object once at the call, so a later change of the object does not change the run. The exports of `runMain` have doc comments.
