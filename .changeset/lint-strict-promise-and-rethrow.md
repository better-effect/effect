---
'@better-effect/lint': patch
---

The `strict` preset now switches on `no-promise-executor-return` as an error and `preserve-caught-error` as a warning. Call `resolve(value)` in a block body instead of returning from a promise executor. Pass the caught error as `{ cause: error }` when you throw a new one.
