---
'@better-effect/lint': patch
---

`no-unsafe-transient` also reads the `retryOnError` option of `retry()` from `@better-effect/schedule`, so a call that passed before can be reported. It reports a filter that lets through a same-file class declaring `transient = false`, and a deadlock or serialization failure named on a retry of one airlocked statement.
