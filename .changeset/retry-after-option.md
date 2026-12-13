---
'@better-effect/schedule': patch
---

`retry` takes a `retryAfter` option: a reader that returns the wait a failure asks for, or `false` to turn the hint off. By default only the failure's own non-negative finite `retryAfter` field is a hint, on an object or a function. The default reader is exported as `DEFAULT_RETRY_AFTER`. `retry` copies a list of names given to `retryOnError` at the call. This breaks code that relied on an inherited `retryAfter` field.
