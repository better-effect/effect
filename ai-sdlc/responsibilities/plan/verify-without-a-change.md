# Verify without a change

<when>

- The issue only reruns a stated check, and its dependencies are merged.
- Or another merged PR already meets every acceptance criterion.

</when>

<do>

- Ask the director to run the check on the main branch: send a `run-tests` request with `base` `origin/main` for a spec, or a `run-target` request for a target, and read the report (`ai-sdlc/common-knowledge/worktree.md`). A CI run of the main commit does not stand in for the rerun.
- When it has no findings: add the effect `comment` with the marker <fact>tracker.markers:verified</fact>, the commit, the count of spec files and the command. For several runs, name the first there and list each one under it.
- For a delivered issue: name the PR that delivered it. Give the evidence for each criterion. Name each one that is met in another form: plan review judges it.
- For a criterion that asks for the full check, which no request runs, the evidence is the green CI of the PR that delivered the issue. When no PR delivered it, ask for the targets `test`, `typecheck` and `lint` of each project that the issue names, and give those reports.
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
