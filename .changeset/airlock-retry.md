---
'@better-effect/core': patch
'@better-effect/lint': patch
---

`airlock` takes the retry options of `retry()`: `retryOnError`, `times`, `delay` and `policy`. `isTransient(failure)` is new
and is the default test: a failure whose `transient` property is `true` is tried again.
Breaking: the `transient` and `retry` keys and the types `TransientClass`, `AirlockRetry`, `TransientAirlockOptions` and
`NoRetryAirlockOptions` are removed (write `retryOnError: false` where you wrote `retry: false`), and the constants
`AIRLOCK_RETRY_BASE_MS` and `AIRLOCK_RETRY_MAX_DELAY_MS` are now `AIRLOCK_RETRY_BASE` and `AIRLOCK_RETRY_MAX_DELAY`.
Breaking: a flagged failure is now retried without any option, and when the retries run out, `airlock` returns the last
classified failure through the typed channel, so `recover` can handle it. Before, the run ended as a defect.
Lint: the promise migration writes `retryOnError: false`.
