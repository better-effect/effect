---
'@better-effect/kernel': patch
'@better-effect/core': patch
'@better-effect/schedule': patch
---

`Policy`, `PolicyInfo`, `RetryOnError` and `RetryDelay` now live in the kernel. Core and schedule re-export `Policy`, `PolicyInfo` and `RetryOnError`. The kernel root exports `Work`.

Breaking: an `airlock` policy callback reads `info.error` as optional. A schedule `retryOnError` callback may return `PromiseLike<boolean>`.
