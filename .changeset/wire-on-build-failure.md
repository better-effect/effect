---
'@better-effect/wire': patch
'@better-effect/lint': patch
'@better-effect/cli': patch
---

Breaking: `wire` takes `onBuildFailure: 'retry' | 'keep'` instead of `retryFailedBuild`, `WIRE_DEFAULTS` holds `onBuildFailure: 'retry'`, and any other value is a `TypeError` at the call. The migrate rules and the compose codemod write `onBuildFailure: 'keep'` where they wrote `retryFailedBuild: false`.
