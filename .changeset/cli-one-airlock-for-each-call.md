---
'@better-effect/cli': patch
---

`runCheckCommand` ends as aborted when its caller aborts it, and no longer reports an internal error; messages and exit codes of failures are unchanged.
