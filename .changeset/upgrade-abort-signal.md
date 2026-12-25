---
'@better-effect/cli': patch
---

`upgrade` obeys `context.signal`. An abort stops the running child process, starts no further stage, removes the before worktree, writes `upgrade.json` and rejects with `signal.reason`. Rewritten files stay as they are. `Exec.run`, `Git.isClean`, `Git.headSha` and `PolishRequest`, the argument of `PolishHarness.fix`, have a new optional `signal`. A custom port that ignores it stays valid.
