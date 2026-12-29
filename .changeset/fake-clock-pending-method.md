---
'@better-effect/kernel': minor
'@better-effect/test': minor
'@better-effect/kit': minor
---

`FakeClock.pending` is now a method that returns a new array of absolute deadlines, in ms on the `now()` scale, on each call: replace `clock.pending` with `clock.pending()`. Search for `.pending` by text, because `clock.pending.length` still compiles. A virtual `sleep(0)` resolves on the next settle turn of the clock instead of a host timer.
