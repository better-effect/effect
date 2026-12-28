---
'@better-effect/lint': minor
---

The lint rule `no-foreign-fail` reports a `use(...)` call that belongs to an enclosing op and runs inside a sub-op. It no longer reports a sub-op that takes its own `fail` from its context in the body.
