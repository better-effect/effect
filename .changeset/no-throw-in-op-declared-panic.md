---
'@better-effect/lint': patch
---

`no-throw-in-op` also reports a `panic(new X(...))` in an op body when the op spec declares `X`, and offers to return it with `fail`.
