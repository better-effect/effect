---
'@better-effect/lint': patch
---

`explicit-return-type` now has an autofix, so `--fix` writes the inferred return type of an exported function. The fix applies in a TypeScript file to a type of at most 80 characters that is made of primitives, literals, unions, arrays, tuples, type parameters and named types that are usable in the file. Inline object types, function types, names that are not in scope, type predicates and longer types stay editor suggestions.
