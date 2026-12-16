---
'@better-effect/schedule': patch
---

`retry` now waits the larger of a failure's `retryAfter` hint and the planned wait, also when neither `delay` nor
`policy` is given. A hint shorter than the planned wait no longer shortens it.
