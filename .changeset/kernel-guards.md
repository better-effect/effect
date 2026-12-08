---
'@better-effect/kernel': patch
---

New subpath `@better-effect/kernel/guards`: `isRecord`, `isArray`, `isFunction`, `isNonNegativeInteger`,
`isNonNegativeSafeInteger`, `isPositiveSafeInteger`, `isNonNegativeFinite`, `propertyOf`, `errorMessage` and `errorCode`.
Every guard takes `unknown` and narrows it. The packages use these guards in place of their own copies.
