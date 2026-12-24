# Save the work of a stopped worker

<when>

- The watch runs.
- A row of the worker-report part of `inputs/team-state.json` holds `UNPUSHED` or `UNCOMMITTED`.

</when>

<do>

- Read the row of the issue in the worker-report part of `inputs/team-state.json`. The row holds the worker, the issue, the PR, the session and the verdicts. For its worktree, its files and its next step, run <action>telemetry:workers</action> with `--issue <n>`. It is a local read.
- `UNCOMMITTED`: commit nothing. Post one comment on the issue with the path of the worktree and the list of the files. The runner goes on in that worktree only when all of these hold: the same runner instance made it, its run has ended, the next run is for the same issue in the same state, that state is no review state, and no process works in it. Otherwise the next run makes its own worktree with the suffix `-2`, and its worker reads the path and the file list in your comment.
- A row with no worker: change nothing in its worktree.
- `UNPUSHED`: push nothing. The runner keeps the worktree of a run that ends with commits that are not pushed. The next run of the item goes on in it only under the conditions of the line above. Name the row in the note.
- Log each comment in the watch note.
- Name each other row that holds a verdict in the watch note once: the slot or `-`, the issue, the worktree and each verdict. This covers `GIT-BROKEN`, `CLAIM-WITHOUT-WORKER`, `QUEUED-BEHIND-FAILED-RUN`, `FAILED-AT-START`, an `UNPUSHED` row, and each verdict that a newer tool adds. The step that names a stuck run logs `HUNG-TOOL`, `HUNG-MODEL` and `DIED`.

</do>

<do-not>

- Do not push, commit, stash, reset or remove a file in a worktree of another run.
- Do not free a claim.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/team-tools/work-order.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>

<setup>

- `ai-sdlc/repository/setup/telemetry.md`

</setup>
