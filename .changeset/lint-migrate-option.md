---
'@better-effect/lint': patch
---

`migrate-option` rewrites Effect `Option` to `T | undefined`, or to a `some`/`none` data union when `T` may be `undefined`.
