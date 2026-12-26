# Route: in plan, by the newest marker

Route by the newest marker that is not a claim, released or trace marker: `ai-sdlc/common-knowledge/tracker/markers.md`.

Before your order the runner made a scratch worktree at `origin/main` and ran the plan-base check. The runner does not run the changed-lint check in a worktree that is not installed. `inputs/measurements.md` names the worktree and the status of each check. Ask for a scratch worktree with the request `scratch-worktree` only when that file says that none was made. For a check that did not run, read its file in `inputs/`: it gives the reason.

<switch>

- When the issue is closed: go back to your task.
- When it is an approved plan verdict of a plan that concludes `Not needed`: the close did not land, and no row closes the issue from the state plan. Write no plan and post no verdict. Add the effect `comment` with the marker <fact>tracker.markers:plan-ready</fact> for the same plan. Add the effect `swap-state-label` from `plan` to `plan-review`, with the row `plan-handoff`. The next plan review closes the issue. The outcome is `handed-off` with the release reason `handoff`, and go back to your task.
- When it is an approved plan verdict: the review missed its label swap. Write no plan. Read `ai-sdlc/responsibilities/plan-review/write-the-plan-verdict.md`.
- When it is "plan ready": the hand-off missed its label swap. Write no plan. Add the effect `swap-state-label` from `plan` to `plan-review`, with the row `plan-handoff-swap-repair`. The outcome is `handed-off` with the release reason `handoff`, and go back to your task.
- When it is "lint plan gap": read `ai-sdlc/responsibilities/plan/add-files-for-a-plan-gap.md`.
- When it is "conflict" or "failed check", and a verdict that requests changes came before it with no "plan ready" marker between: answer the findings and fix the break in one round. Take the conflict or the failed check as one more finding. Read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is "conflict" or "failed check": the PR broke before code review. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When it is "plan gap", and a verdict that requests changes came before it with no "plan ready" marker between: answer the findings and close the gap in one round. Take the gap as one more finding. Read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is "plan gap": read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When the marker is `SETTLED` and it asks for a change of an approved plan, not for a step of `write-a-plan.md`: amend the plan with the text of the marker as the gap. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When the marker is `SETTLED`: follow the step it names in `ai-sdlc/responsibilities/plan/write-a-plan.md`.
- When it is an `ANSWER` marker after a verdict that requests changes, also with a `QUESTION` or `NEEDS-HUMAN` marker between them: read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is an `ANSWER` marker after a `QUESTION` or a `NEEDS-HUMAN` marker of RED or GREEN on an approved plan, also when the issue moved back to plan: amend the plan with the answer as the gap. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When it is an `ANSWER` marker after an approved plan verdict: the person reopened the approved plan. Amend the plan with the answer as the gap. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When it is an `ANSWER` marker that names an open issue that must close first: write no plan. The outcome is `blocked`, with the effect of the case "Blocked by another open issue" of `ai-sdlc/common-knowledge/team-tools/work-order.md`.
- When it is an `ANSWER` marker, and a "conflict" or "failed check" marker came before it with no "plan ready" marker between: amend the plan for the break and the answer in one round. Take the conflict or the failed check as the gap, and the answer as part of it. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When it is an `ANSWER` marker after a `QUESTION`, plan with the answer. Read `ai-sdlc/routes/in-plan-by-kind-of-issue.md`.
- When it is a verdict that requests changes, and a "conflict" or "failed check" marker came before it with no "plan ready" marker between: answer the findings and fix the break in one round. Take the conflict or the failed check as one more finding. Read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is a verdict that requests changes: read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is "red ready" or "green ready": a review sent the issue back to plan and posted its finding only on the PR. Read the newest review of the PR, its inline comments too (`inputs/pr-review-comments.json` in a worker run), and take its critical finding as the plan gap. A comment that is no marker, for example a desk note, does not change this route. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When no marker of a plan stands on the issue, and the body already holds a `Base:` line and a 5W1H block for each file: a run stopped before its hand-off. Refresh the plan against the newest main and do not write it again. Read `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.
- Otherwise: read `ai-sdlc/routes/in-plan-by-kind-of-issue.md`.

</switch>
