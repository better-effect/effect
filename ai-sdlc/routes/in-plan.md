# Route: in plan, by the newest marker

Route by the newest marker that is not a claim, released or trace marker: `ai-sdlc/common-knowledge/tracker/markers.md`.

Before your order the runner made a scratch worktree at `origin/main`, and ran the plan-base check and the changed-lint check in it. `inputs/measurements.md` names the worktree and the status of each check. Ask for a scratch worktree with the request `scratch-worktree` only when that file says that none was made.

In this route a verdict that requests changes is a verdict of any review: a plan review verdict on the issue, or a red review or code review verdict on the PR.

An earlier run of this item can end before its hand-off. Its body edit and its comments are then on the issue, and its plan ready marker is missing. The newest marker is still the marker that the earlier run started from, so this route gives the same line again. `ai-sdlc/common-knowledge/claiming/runs-and-slots.md` says what a later run of the same item keeps and what it checks again. Read its section "A later run of the same item" before you write a plan or an answer that the issue already holds.

<switch>

- When the issue is closed: go back to your task.
- When it is an approved plan verdict: the review missed its label swap. Write no plan. Read `ai-sdlc/responsibilities/plan-review/write-the-plan-verdict.md`.
- When it is "plan ready": the hand-off missed its label swap. Write no plan. Add the effect `swap-state-label` from `plan` to `plan-review`, with the row `plan-handoff-swap-repair`. The `step` of the result is `in-plan`, the name of this file: the repair has no responsibility file. The plan-base check does not change this line. When `inputs/plan-base-check.txt` lists files, make the swap too, and name those files in the summary: plan review reads the same check. The outcome is `handed-off` with the release reason `handoff`, and go back to your task.
- When it is "lint plan gap": read `ai-sdlc/responsibilities/plan/add-files-for-a-plan-gap.md`.
- When it is "conflict" or "failed check", and a verdict that requests changes came before it with no "plan ready" marker between: answer the findings and fix the break in one round. Take the conflict or the failed check as one more finding. Read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is "conflict" or "failed check": the PR broke before code review. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When it is "plan gap", and a verdict that requests changes came before it with no "plan ready" marker between: answer the findings and close the gap in one round. Take the gap as one more finding. Read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is "plan gap": read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When the marker is `SETTLED`, and a verdict that requests changes came before it with no "plan ready" marker between: the findings of that verdict are still open. Answer them, and use the settled answer for the finding that it settles. Read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When the marker is `SETTLED` and it asks for a change of an approved plan, not for a step of `write-a-plan.md`: amend the plan with the text of the marker as the gap. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When the marker is `SETTLED`: follow the step it names in `ai-sdlc/responsibilities/plan/write-a-plan.md`. When the marker names no step of that file, plan with its answer from the first step. When the body already holds the plan for that answer, write no second plan. Do only the steps that are missing, and check the saved plan as the section "A later run of the same item" says in `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`.
- When it is an `ANSWER` marker after a verdict that requests changes, also with a `QUESTION` or `NEEDS-HUMAN` marker between them: read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is an `ANSWER` marker after a `QUESTION` or a `NEEDS-HUMAN` marker of RED or GREEN on an approved plan, also when the issue moved back to plan: amend the plan with the answer as the gap. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When it is an `ANSWER` marker after an approved plan verdict: the person reopened the approved plan. Amend the plan with the answer as the gap. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When it is an `ANSWER` marker that names an open issue that must close first: write no plan. The outcome is `blocked`, with the effect of the case "Blocked by another open issue" of `ai-sdlc/common-knowledge/team-tools/work-order.md`.
- When it is an `ANSWER` marker, and a "conflict" or "failed check" marker came before it with no "plan ready" marker between: amend the plan for the break and the answer in one round. Take the conflict or the failed check as the gap, and the answer as part of it. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When it is any other `ANSWER` marker, after a `QUESTION` marker or with no `QUESTION` marker before it: plan with the answer. A person can answer a blocked release or a note with no question marker, and that answer counts the same. Read `ai-sdlc/routes/in-plan-by-kind-of-issue.md`.
- When it is a verdict that requests changes, and a "conflict" or "failed check" marker came before it with no "plan ready" marker between: answer the findings and fix the break in one round. Take the conflict or the failed check as one more finding. Read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is a verdict that requests changes, and an answer comment for that verdict already stands after it: an earlier run answered the findings and ended before its plan ready marker. The first line of an answer comment is `Plan round <n>: answers to the <stage> round <m> findings`. Post no second answer comment. Check each finding against the saved answer and the body, as `ai-sdlc/common-knowledge/claiming/runs-and-slots.md` says. When a finding has no answer, or the body lacks its fix, answer only that finding in one new comment and fix the body, as `ai-sdlc/responsibilities/plan/answer-plan-findings.md` says. When each finding has its answer and the body holds the fix, read `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.
- When it is a verdict that requests changes: read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is "red ready" or "green ready": a review sent the issue back to plan and posted its finding only on the PR. Read the newest review of the PR, its inline comments too (`inputs/pr-review-comments.json` in a worker run), and take its critical finding as the plan gap. A comment that is no marker, for example a desk note, does not change this route. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- Otherwise: read `ai-sdlc/routes/in-plan-by-kind-of-issue.md`.

</switch>
