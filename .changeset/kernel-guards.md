---
'@better-effect/kernel': patch
---

New subpath `@better-effect/kernel/guards`: `isRecord`, `isRecordOrArray`, `isArray`, `isFunction`, `isNonNegativeInteger`,
`isNonNegativeSafeInteger`, `isPositiveSafeInteger`, `isNonNegativeFinite`, `propertyOf`, `errorMessage`, `errorCode`
and `outcomeMessage`. Every guard takes `unknown` and narrows it. The packages use these guards in place of their own copies.
