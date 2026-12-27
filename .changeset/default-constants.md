---
'@better-effect/core': patch
'@better-effect/kernel': patch
---

`@better-effect/core` now exports a named constant for each default a run can override: `DEFAULT_ATTEMPT`, `DEFAULT_CLOCK`, `DEFAULT_CONCURRENCY`, `DEFAULT_DETACH_GRACE`, `DEFAULT_RANDOM` and `DEFAULT_SIGNAL`. `@better-effect/kernel` exports the same names except `DEFAULT_CONCURRENCY`. The default clock object is now frozen.
