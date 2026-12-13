---
'@better-effect/lint': patch
---

`no-unsafe-transient` reads the `retryOnError` option of a core `airlock(...)`. It reports a predicate that accepts every failure, a tag, a tag list, an `instanceof` check or a tag comparison that lets through a same-file class declaring `transient = false`, and a deadlock or serialization failure named on an airlock that wraps one SQL statement. The removed `transient` list is no longer read.

Breaking: the message ids `transientUnjustified` and `transientNotLiteral` are replaced by `retryAll`, `retryNotTransient` and `retryDeadlock`.
