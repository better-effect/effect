---
'@better-effect/lint': patch
---

`migrate-schema` now names an async or generator function as the reason when it leaves a `Schema.makeFilter` in place, and says how to rewrite it. The messages of synchronous filters are unchanged.
