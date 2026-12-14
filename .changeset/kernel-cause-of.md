---
'@better-effect/kernel': patch
'@better-effect/core': patch
---

`causeOf(result)` gives the value behind a result that is not ok: the failure's error, the defect or the abort reason. `settleSync` is now typed `Ok<A> | { kind: 'defect' }`, because it never gives a failure or an abort.
