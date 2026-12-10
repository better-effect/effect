---
'@better-effect/kernel': patch
---

`propertyOf` in `@better-effect/kernel/guards` now takes a guard as its third argument and returns `T | undefined`: the property
when the guard accepts it, `undefined` for a missing key, a non-object value or a property the guard refuses. New guards
`isString`, `isNumber` and `isBoolean`. This is a breaking change at alpha: every `propertyOf(value, key)` call must pass a guard.
