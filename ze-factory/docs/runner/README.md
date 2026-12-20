# The spec of the runner

The runner (agent-director) does the mechanical work of a run. These files hold the rules that it follows. They moved here from `ai-sdlc/`, because a worker session does none of this work and no file on its path names them.

How to read them:

- "You" is the runner of one slot, unless a sentence says another subject.
- A code is written as an id in backticks, for example `tracker:create-claim` or `limits:beat`. Resolve it as `ai-sdlc/common-knowledge/codes.md` says: the part before the colon is a file, and the part after it is the key of a line in that file. An action that moved here from the setup files has no line there any more. Its line is in a file of this folder, as a line that starts with ``- `key`:``, for example in the section "Tracker actions of the runner for a claim" of `claims.md`. Search this folder for the key.
- A path that starts with `ai-sdlc/` names a process file that still holds a rule or a fact. The rows that the runner parses (the limits, the markers, the transition tables, the route files, the inputs file and the round number file) stay in `ai-sdlc/`.
- A file of this folder is not a process doc. The process-docs check does not read it.

The files:

- `ze-factory/docs/runner/claims.md`: the claim, the lease, the beat, the takeover, the release, the pick list and the checks before a claim. Package: `ze-factory/domain/claims`. The release is in `ze-factory/domain/director`.
- `ze-factory/docs/runner/sessions.md`: the slots, the terminals, the sessions and the clear after each item. Package: `ze-factory/domain/sessions`. The clear commands are in `ze-factory/harnesses/`.
- `ze-factory/docs/runner/worktrees.md`: the worktree of a run, the scratch worktree, the prepare steps and the stand on the base. Package: `ze-factory/domain/worktrees`.
- `ze-factory/docs/runner/effects-and-writes.md`: the result file, the effects, the write of each effect, the ownership check before a write and the retry of a failed call. Package: `ze-factory/domain/effects`. The finish of a run is in `ze-factory/domain/director`.
- `ze-factory/docs/runner/gates.md`: the checks that run before a push. Package: `ze-factory/domain/gates`.
- `ze-factory/docs/runner/telemetry-and-usage.md`: the trace note, the usage of a run and the telemetry self-check. Package: `ze-factory/domain/director`. The usage reader is in `ze-factory/adapters/telemetry`.
- `ze-factory/docs/runner/work-order.md`: the input files of a work order, the measurements that run before an order and the checks of a result file. Package: `ze-factory/domain/work-order`.
- `ze-factory/docs/runner/jobs.md`: the job lease, the team state and the sweep log. Package: `ze-factory/domain/jobs`.
