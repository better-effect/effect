---
'@better-effect/kernel': patch
---

`ObservedEnding` and `CombinedEnding` are generic type aliases with a type parameter for the failure value, and `combineEndings` and `endWith` are generic in the same parameter. A context value under the join key that is not a join now means "no join".
