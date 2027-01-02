---
'@better-effect/cli': patch
---

`Exec.run` takes a `timeout` in milliseconds. When it passes, the child process is killed and `ExecResult.stopped` is `'timeout'`. An abort still rejects with the reason of the signal. A custom port that ignores the `timeout` stays valid.
