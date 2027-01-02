---
'@better-effect/kernel': patch
---

`onAborted()` removes its listener when the registration throws, and passes the same error on.
