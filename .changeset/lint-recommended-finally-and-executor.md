---
'@better-effect/lint': patch
---

The `recommended` and `strict` presets, and the oxlint `recommended.json`, switch on `no-unsafe-finally` and
`no-async-promise-executor` at error. Fix a finding by moving the statement out of `finally`, and by removing `async`
from a promise executor.
