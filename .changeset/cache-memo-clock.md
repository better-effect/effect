---
'@better-effect/cache': patch
'@better-effect/kit': patch
---

`memo` takes a `clock` option, and expiry no longer reads the clock of the run. A caller that moves expiry with a fake run clock passes that clock to `memo`.
