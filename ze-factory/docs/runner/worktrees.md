# Runner: worktrees

Package: `ze-factory/domain/worktrees`. It does the worktree of a run, the scratch worktree, the prepare steps and the stand on the base.

## The worktree of a run

- When a run makes a worktree, the runner marks it at once with the run id: `vcs:mark-worktree-run`. The mark lives in the admin folder of the worktree, not in the tree, so a branch never holds it.
- A worktree belongs to the run whose id `vcs:read-worktree-run` prints. A run removes, commits in or pushes from only its own worktree.
- A run that continues a paused claim of its slot reads the mark of the old worktree. The old worktree is a path from `vcs:list-worktrees` whose folder name is `<state>-<n>` or `<state>-<n>-<k>`, with the number of the issue. When it prints the run id of the paused run, and no process works in the worktree (`vcs:list-worktree-processes`), mark it with the new run id and continue in it. Otherwise make a new worktree with the suffix `-2`.
- An old worktree with no mark was made before the marks. Continue in it only when all three are true: the trace note of the paused run names its path, its HEAD is the commit that the checkpoint or the trace names, and no process works in it. Then mark it. Otherwise make a new worktree with the suffix `-2`.
- A worktree with a process that the run did not start is not removed, also when the outcome removes it. A daemon of the build tool is no process of a run. A process is the run's only when its command is one that the run started, for example a gate of the run. End such a process, then list the processes again (`vcs:read-process-start` gives the start of each). Remove the worktree only when the list shows no process, or only a daemon of the build tool. Name the worktree and the process in the trace note.
- A dirty worktree is never removed by the finish. It stays for recovery.
