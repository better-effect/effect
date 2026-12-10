---
'@better-effect/lint': patch
---

`forward-signal` no longer reports a synchronous `child_process` call. It now follows an airlock that sits in a local constant, comes from a factory, or is a function parameter. The last two need type information.
