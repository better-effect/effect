---
'@better-effect/schedule': patch
---

Breaking: the breaker duration is now `cooldown`, not `open`, in `BreakerOptions` and `BREAKER_DEFAULTS`. This applies to `@better-effect/schedule` and `@better-effect/kit/schedule`. No alias is kept.

- `breaker({ open: 1200 })` becomes `breaker({ cooldown: 1200 })`.
- `BREAKER_DEFAULTS.open` becomes `BREAKER_DEFAULTS.cooldown`.

The value is still in milliseconds, and the stored state name `'open'` is unchanged. JavaScript that still passes only `open` gets the 30,000 ms default.
