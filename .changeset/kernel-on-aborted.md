---
'@better-effect/kernel': patch
---

`@better-effect/kernel/internal` exports `onAborted()`, which runs a callback once when a signal is really aborted and returns a function that stops the listening.
