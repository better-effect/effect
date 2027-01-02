---
'@better-effect/schedule': patch
---

Three policy builders for `retry`. `exponential(options)` takes `ExponentialOptions` and returns a wait that grows by a factor at each attempt, up to `maxDelay`. `jitter(policy)` turns each wait into a random part of it (full jitter). `maxElapsed(policy, ms)` stops once the run has lasted longer than the limit. The defaults are exported: `DEFAULT_EXPONENTIAL_FACTOR` is 2 and `DEFAULT_EXPONENTIAL_MAX_DELAY` is `Infinity`, so there is no cap. `jitter` also takes a `JitterRange`, a band of multipliers. The range is deprecated: it is kept for Effect behaviour in migrated code. The package now ships its doc pages in `docs`.
