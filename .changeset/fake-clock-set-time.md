---
'@better-effect/kernel': minor
'@better-effect/test': minor
'@better-effect/kit': minor
'@better-effect/lint': minor
---

The `FakeClock` method `set` is renamed to `setTime`. The old name is removed with no alias before v1: write `clock.setTime(time)` for `clock.set(time)`. The `migrate-time` rule now writes the new name.
