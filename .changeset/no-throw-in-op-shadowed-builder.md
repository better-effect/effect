---
'@better-effect/lint': patch
---

`no-throw-in-op` no longer reports a `panic` in a body that is passed to a local `op`, or to the `op` of a local value that hides the core namespace.
