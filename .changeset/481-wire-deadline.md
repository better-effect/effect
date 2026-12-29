---
'@better-effect/wire': patch
---

A wiring has `waitUntil` and `shutdown` for detached work, and `wire` takes `background.deadline`. Disposal waits for the detached work up to the deadline, then aborts it, waits for its cleanup and releases the built values.
