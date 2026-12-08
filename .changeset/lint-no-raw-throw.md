---
'@better-effect/lint': patch
---

The new repository rule `no-raw-throw` reports every `throw` statement, in the kernel too, and points to `panic`. The `rawThrow` message leaves `kernel-boundary`.
