---
'@better-effect/wire': patch
'@better-effect/kit': patch
'@better-effect/kernel': patch
---

`wire` takes `onError`; an error that no caller receives goes to it, or to `reportError` or `console.error`. An abandoned build that failed is no longer kept with `onBuildFailure: 'keep'`.

A caller that aborts during factory startup leaves its wait immediately. A wiring preserves the caller’s abort reason, including NaN, and releases its shutdown listener when the build ends. The internal kernel entry exports `writeConsoleError` and `linkAbort` now accepts an object with an abort method.
