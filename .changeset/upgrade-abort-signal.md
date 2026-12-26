---
'@better-effect/cli': patch
---

`upgrade` obeys `context.signal`. An abort stops the running child process, starts no further stage, removes the before worktree, writes `upgrade.json` with exit code 7 and rejects with the reason of the signal. `Exec.run`, `Git.isClean`, `Git.headSha` and the request of a polish harness accept a `signal`. A custom port that ignores it stays valid.
