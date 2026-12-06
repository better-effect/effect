---
'@better-effect/lint': patch
---

The `strict` preset now switches on `no-promise-executor-return` (error) and `preserve-caught-error` (warn).
Fix an executor that returns a value by calling `resolve(value)` in a block body and returning nothing. Fix a rethrow
inside `catch` by passing the caught error as `{ cause: error }`.
The objects and lists that the package exports for its presets are frozen: copy one before you change it.
