# Save the work of a stopped worker

<when>

- The watch runs.
- A row of the worker-report part of `inputs/team-state.json` holds `UNPUSHED` or `UNCOMMITTED`.

</when>

<do>

- Read the row of the issue in the worker-report part of `inputs/team-state.json`. For its worktree, its files and its next step, run <action>telemetry:workers</action> with `--issue <n>`.
- `UNPUSHED`, and the row has a worker: push the commits to the branch `issue-<n>`: run <action>vcs:push-detached</action> inside that worktree. Do it only when the newest claim marker of the issue names that worker, and the row holds `DIED`, `HUNG-TOOL` or `HUNG-MODEL`, or the last event of its session is older than <fact>limits:silence</fact>.
- `UNCOMMITTED`: commit nothing. Post one comment on the issue with the path of the worktree and the list of the files. The worker that takes the claim over makes its own worktree with the suffix `-2`. It does not continue in that worktree, because a process of the old run can still work in it. It reads the path and the file list in your comment.
- A row with no worker: change nothing in its worktree.
- `UNPUSHED` that does not meet the conditions above: push nothing.
- Log each push and each comment in the watch note.
- Name each other row that holds a verdict in the watch note once: the slot or `-`, the issue, the worktree and each verdict. This covers `GIT-BROKEN`, `CLAIM-WITHOUT-WORKER`, `QUEUED-BEHIND-FAILED-RUN`, `FAILED-AT-START`, an `UNPUSHED` that you did not push, and each verdict that a newer tool adds. The step that names a stuck run logs `HUNG-TOOL`, `HUNG-MODEL` and `DIED`.

</do>

<do-not>

- Do not push from the worktree of a live session.
- Do not push with force.
- Do not commit, stash, reset or remove a file in a worktree of another run.
- Do not free a claim.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/team-tools/work-order.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>

<setup>

- `ai-sdlc/repository/setup/telemetry.md`
- `ai-sdlc/setup/vcs.md`

</setup>
