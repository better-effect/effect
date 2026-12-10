---
'@better-effect/schedule': patch
---

A retry policy now reads one `PolicyInfo<E, A>`, which adds `startedAt` and declares `random` as a method.
`RetryInfo`, `RetryFailureInfo` and `RetryValueInfo` are removed, and `Policy` takes `<E, A>`, failure type first.
Breaking: a callback that narrowed the old union with `'error' in info` and then read `info.value` as required must
check `info.value !== undefined`.
