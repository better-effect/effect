---
'@better-effect/cli': patch
---

The `check --fix` agent step runs each check in a child process, so a large project finishes with the default Node heap instead of running out of memory.
