---
'@better-effect/kernel': patch
---

The root entry adds `airlockSync(call, toFailure)` and the type `SyncResult`. The door runs one synchronous call and returns `ok`, `failure` or `defect`, never `aborted`.
