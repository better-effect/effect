---
'@better-effect/kernel': patch
'@better-effect/lint': patch
'@better-effect/schema': patch
'@better-effect/wire': patch
---

Object type aliases are now interfaces, and string-keyed objects are written with `Record`. `Ok`, `Err` and `JSONSchemaDocument` no longer fit a parameter typed `Record<string, unknown>`.
