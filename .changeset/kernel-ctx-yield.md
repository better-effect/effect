---
'@better-effect/kernel': patch
'@better-effect/core': patch
---

`ctx.yield()` yields to the event loop and rejects with the abort reason when the op is aborted. `yieldNow` takes `{ signal }` and does the same; without a signal it only yields. Breaking: `OpContext` has a new required member `yield`.
