---
'@better-effect/kernel': patch
---

An unknown `scope` `onExit` or `fakeClock` `sleep` value now throws a `TypeError` that shows what came in. New `DEFAULT_FAKE_CLOCK_SLEEP` and `INVALID_FAKE_CLOCK_SLEEP_MESSAGE`; `INVALID_ON_EXIT_MESSAGE` is now the message prefix.
