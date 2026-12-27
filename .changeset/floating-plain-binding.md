---
'@better-effect/lint': patch
---

`no-floating-op` and `no-orphan-promise` decide a plain statement by the binding a name resolves to. A shadowed `use`, `run`, `settle` or builder is no longer a floating op. A shadowed builder is no longer an op body or an airlock for `no-orphan-promise`. The wrapping fix and the `awaitUse` suggestion stay off when the access they would insert is not the op body's unchanged parameter. A default of that parameter keeps the fix.
