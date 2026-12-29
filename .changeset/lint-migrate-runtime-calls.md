---
'@better-effect/lint': patch
---

`better-effect upgrade` now rewrites `runPromiseExit` of a managed runtime, passes the run options, declares the errors of the run, and names each runtime call that it cannot rewrite.
