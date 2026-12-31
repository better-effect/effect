---
'@better-effect/cli': patch
---

The generate stage writes the command recipe `airlocks/process.ts` when a migrated file imports it. The recipe returns stdout and stderr as text, fails with a typed `CommandFailed` and forwards cancellation to the child process.
