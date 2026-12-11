---
'@better-effect/core': patch
---

The root entry now exports `scope`, `AbandonedWork`, `DEFAULT_ON_EXIT`, `DEFAULT_ABANDON_AFTER`, the four
`AIRLOCK_RETRY_*` defaults and the types `ScopeOptions` and `FailureClass`.
`scope` accepts `abandonAfter: Infinity`, which waits for aborted children without a limit.
