---
'@better-effect/lint': patch
---

The `recommended` and `strict` presets, and the oxlint file `recommended.json`, now switch on the core rules
`no-unsafe-finally` and `no-async-promise-executor`. Fix a finding by moving the `return` or `throw` out of `finally`,
and by removing `async` from the executor of `new Promise`.
