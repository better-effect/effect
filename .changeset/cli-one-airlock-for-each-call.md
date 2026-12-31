---
'@better-effect/cli': patch
---

An op of the cli that gets a signal, such as `runCheckCommand`, `runPolish` or `preflight`, ends as aborted when its caller aborts it, and no longer turns the abort into an error or an answer of its own; messages and exit codes of failures are unchanged.
