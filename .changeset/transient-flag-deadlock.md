---
'@better-effect/lint': patch
---

`transient-flag` has a new report, `transientDeadlock`: a deadlock or serialization failure class (name matching `deadlock` or `serializ`, any case) that an airlock `classify` can return and that has `transient = true`. The recommended, strict and migrate-from-effect presets include the rule at error.

Breaking: such a class must declare `readonly transient = false`. Name it in the `retryOnError` of the airlock that wraps the whole transaction.
