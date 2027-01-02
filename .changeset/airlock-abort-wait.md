---
'@better-effect/core': minor
'@better-effect/kernel': minor
'@better-effect/schema': patch
---

`airlock` takes the new option `abandonOnAbort`, and `DEFAULT_ABANDON_ON_ABORT` (`false`) names its default. With `true`, an abort of the run ends the wait for a pending call at once. The call goes on, and its side effects are not undone. An exhaustive list of the exports of `core` or `kernel` gains one name.

`schema` sets the option for its foreign calls. A standalone `decode` or `encode` still returns on abort. Inside `race`, `any`, `all`, `allSettled` or a scope that spawned the child, the owner now waits for the pending validator or encoder. The combinators have no limit for this wait. A scope can set `abandonAfter` and then reports `AbandonedWork`.
