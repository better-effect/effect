---
'@better-effect/cli': patch
'@better-effect/kernel': minor
'@better-effect/core': minor
---

`better-effect upgrade` stops cleanly on SIGINT and SIGTERM: the first signal aborts the run, the cleanup ends, and the process exits with 130 or 143. A second signal ends the process at once. The `signals` option of `runMain` also accepts `{ once: [...] }`, which removes all the listeners of the call on the first of these signals. An array and an omitted option behave as before.
