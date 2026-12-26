---
'@better-effect/schedule': minor
---

Breaking: the `onAttempt` hook of `retry` receives an `AttemptEvent` in place of a `PolicyInfo`: one `start` before each run and one end event after it. `AttemptEvent` and `AttemptPosition` are new exports.
