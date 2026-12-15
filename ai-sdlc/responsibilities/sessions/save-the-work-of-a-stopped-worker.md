# Save the work of a stopped worker

<when>

- The watch runs.
- A row of <action>telemetry:workers</action> holds `UNPUSHED` or `UNCOMMITTED`.

</when>

<do>

- Read the row with <action>telemetry:workers</action> and `--issue <n>`. It gives the worktree, the files and the next step.
- `UNPUSHED`, and the row has a worker: push the commits to the branch `issue-<n>`: run <action>vcs:push-detached</action> inside that worktree. Do it only when the newest claim marker of the issue names that worker, and the row holds `DIED`, `HUNG-TOOL` or `HUNG-MODEL`, or the last event of its session is older than <fact>limits:silence</fact>.
- `UNCOMMITTED`: commit nothing. Post one comment on the issue with the path of the worktree and the list of the files. The worker that takes the claim over continues in that worktree.
- A row with no worker: change nothing in its worktree.
- `UNPUSHED` that does not meet the conditions above: push nothing.
- Log each push and each comment in the watch note.
- Name each other row that holds a verdict in the watch note once: the slot or `-`, the issue, the worktree and each verdict. This covers `GIT-BROKEN`, `CLAIM-WITHOUT-WORKER`, `QUEUED-BEHIND-FAILED-RUN`, `FAILED-AT-START`, an `UNPUSHED` that you did not push, and each verdict that a newer tool adds. The stop step (`ai-sdlc/responsibilities/sessions/stop-a-stuck-run.md`) logs `HUNG-TOOL`, `HUNG-MODEL` and `DIED`.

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

- `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>

<setup>

- `ai-sdlc/repository/setup/telemetry.md`
- `ai-sdlc/setup/vcs.md`

</setup>
