---
'@better-effect/lint': patch
---

`forward-signal` also reports a controller signal that op code passes on without linking it to the run signal. Its autofix writes `AbortSignal.any([ctx.signal, controller.signal])`. Code that passes such a signal now needs the fix or an inline disable with a reason.
