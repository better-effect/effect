---
'@better-effect/lint': patch
---

`migrate-schema` reports an Effect `Model.Class` and leaves its text as it is. The migrate rules no longer take a local name for an Effect import when a `var` of a nested block declares it, and they still see the import in a `switch` expression whose cases declare the same name.
