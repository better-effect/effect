---
'@better-effect/lint': patch
---

The new repository rule `no-raw-throw` reports every `throw` statement in source, tools and test files, and points to `panic`. Only the rule fixtures, which throw on purpose, are left out. The `rawThrow` message leaves `kernel-boundary`.
