---
'@better-effect/lint': patch
---

`better-effect upgrade` now rewrites `RequestResolver.makeBatched` to
`batch(loader, { maxBatch, window })` and `Effect.request` to a call of that loader.
