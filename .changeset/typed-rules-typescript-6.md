---
'@better-effect/lint': patch
---

The typed rules read type flags from the program's own TypeScript instead of fixed numbers, so `no-floating-op` and `no-leaky-failure-body` report again under TypeScript 6.0. When a flag cannot be read, a rule reports nothing and never throws.
