---
'@better-effect/lint': patch
---

`no-throw-in-op` no longer offers `returnFail` in a body that writes `ctx.fail`, because the inserted call would reach the new value. The throw is still reported.
