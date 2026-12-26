---
'@better-effect/wire': patch
'@better-effect/kit': patch
---

`wire` takes `onError`; an error that no caller receives goes to it, or to `reportError` or `console.error`. An abandoned build that failed is no longer kept with `onBuildFailure: 'keep'`.
