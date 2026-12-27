---
'@better-effect/kernel': patch
'@better-effect/core': patch
'@better-effect/cache': patch
'@better-effect/schedule': patch
---

Schedule exports a circuit breaker: `breaker`, `BREAKER_DEFAULTS`, `CircuitOpen`, `BreakerOptions` and `BreakerRecord`. `KeyValueStore` now lives in the kernel. Core exports it, and cache still exports it. The kernel exports `waitOrAbort` from `@better-effect/kernel/internal`, which is not for users, and cache now has the kernel as a runtime dependency.
