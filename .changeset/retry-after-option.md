---
'@better-effect/schedule': patch
---

`retry` takes a `retryAfter` option: a reader that answers the retry hint of a failure, or `false` to turn the hint off. The default reader is exported as `DEFAULT_RETRY_AFTER`. By default only the own `retryAfter` field of a failure is a hint, on an object or a function; a field that is only inherited no longer counts. `retry` also copies a list of names given to `retryOnError` at the call, so a later change of the caller's array has no effect.
