---
'@better-effect/cli': patch
'@better-effect/lint': patch
---

The CLI no longer generates `airlocks/main.ts`, and `migrate-run` rewrites `NodeRuntime.runMain` to the core `runMain` call.
