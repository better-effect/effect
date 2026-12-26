---
'@better-effect/kernel': patch
'@better-effect/core': patch
'@better-effect/cache': patch
'@better-effect/schedule': patch
---

Schedule has a rate limiter: `limiter({ limit, window })(op)`. A call over the limit fails with `RateLimitExceeded`, or waits with `wait: true`. New beside it: `LimiterOptions`, `LimiterAlgorithm`, `DEFAULT_LIMITER_ALGORITHM` and `DEFAULT_LIMITER_WAIT`.

`KeyValueStore` now lives in the kernel. Core exports it, and cache still exports it.

Servers that share a store read and then write, so together they can pass the limit by the calls in flight.
