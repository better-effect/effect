---
'@better-effect/lint': patch
---

`migrate-gen` converts a directly yielded inline op only when its builder is the `op` of better-effect. A generator that yields the op of another factory stays as it is and gets a report.
