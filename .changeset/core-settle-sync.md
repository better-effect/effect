---
'@better-effect/core': patch
---

The root entry now exports `settleSync`, which runs a synchronous call and returns `ok` or the thrown value as a
`defect` result.
