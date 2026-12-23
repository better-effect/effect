---
'@better-effect/lint': minor
---

The `migrate-from-effect` preset has a new rule, `no-wire-deps`. It reports `.deps` on a `wire()` result and removes it, because the wiring is the op.
