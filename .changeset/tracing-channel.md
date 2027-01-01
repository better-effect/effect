---
'@better-effect/tracing-channel': patch
'@better-effect/kernel': patch
---

A new package: `tracingChannel()` returns a run hook that publishes each named op on the Node `TracingChannel`
`better-effect:op`.

`@better-effect/kernel/internal` exports `resolvedFieldsOf(next, ctx)`, which lets a hook observe the resolved
attempt and abort classification.
