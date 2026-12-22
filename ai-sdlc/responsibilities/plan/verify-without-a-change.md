# Verify without a change

<when>

- The issue only reruns a stated check, and its dependencies are merged.
- Or another merged PR already meets every acceptance criterion.

</when>

<do>

- Rerun the check on the main branch yourself, in the scratch worktree that `inputs/measurements.md` names. When none was made, ask for one with the outcome `needs-input` and the request `scratch-worktree` with the base `origin/main` (`ai-sdlc/common-knowledge/worktree.md`). A CI run of the main commit does not stand in for the rerun.
- When it has no findings: add the effect `comment` with the marker <fact>tracker.markers:verified</fact>, the commit, the file count and the command.
- For a delivered issue: name the PR that delivered it. Give the evidence for each criterion.
- Add the effect `swap-state-label` from the label of the issue (`plan`, or `green` when the green route sent you) to `plan-review`, with the row `plan-verify`. The outcome is `handed-off` with the release reason `handoff`.
- When the check still has findings: write a normal plan.

</do>

<do-not>

- Do not open a PR.

</do-not>

<then>

- Next state: plan review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
