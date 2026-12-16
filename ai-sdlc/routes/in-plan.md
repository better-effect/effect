# Route: in plan, by the newest marker

Route by the newest marker that is not a claim, released or trace marker: `ai-sdlc/common-knowledge/tracker/markers.md`.

<switch>

- When the issue is closed: go back to your task.
- When it is an approved plan verdict: the review missed its label swap. Write no plan. Read `ai-sdlc/responsibilities/plan-review/write-the-plan-verdict.md`.
- When it is "plan ready": the hand-off missed its label swap. Write no plan. Do the steps "Move the issue to plan review" and "Release the claim" of `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.
- When it is "lint plan gap": read `ai-sdlc/responsibilities/plan/add-files-for-a-plan-gap.md`.
- When it is "conflict" or "failed check", and a verdict that requests changes came before it with no "plan ready" marker between: answer the findings and fix the break in one round. Take the conflict or the failed check as one more finding. Read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is "conflict" or "failed check": the PR broke before code review. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When it is "plan gap", and a verdict that requests changes came before it with no "plan ready" marker between: answer the findings and close the gap in one round. Take the gap as one more finding. Read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is "plan gap": read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When the marker is `SETTLED` after a verdict that requests changes, also with a `QUESTION` or `NEEDS-HUMAN` marker between them: take the settled step as one more finding. Read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When the marker is `SETTLED` and it asks for a change of an approved plan, not for a step of `write-a-plan.md`: amend the plan with the text of the marker as the gap. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When the marker is `SETTLED`: follow the step it names in `ai-sdlc/responsibilities/plan/write-a-plan.md`.
- When it is an `ANSWER` marker after a verdict that requests changes, also with a `QUESTION` or `NEEDS-HUMAN` marker between them: read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is an `ANSWER` marker after a `QUESTION` or a `NEEDS-HUMAN` marker of RED or GREEN on an approved plan, also when the issue moved back to plan: amend the plan with the answer as the gap. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When it is an `ANSWER` marker after an approved plan verdict: the person reopened the approved plan. Amend the plan with the answer as the gap. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When it is an `ANSWER` marker that names an open issue that must close first: write no plan. Do the step "Blocked by another issue" of `ai-sdlc/responsibilities/work/release-a-claim.md`.
- When it is an `ANSWER` marker, and a "conflict" or "failed check" marker came before it with no "plan ready" marker between: amend the plan for the break and the answer in one round. Take the conflict or the failed check as the gap, and the answer as part of it. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- When it is an `ANSWER` marker after a `QUESTION`, plan with the answer. Read `ai-sdlc/routes/in-plan-by-kind-of-issue.md`.
- When it is a verdict that requests changes, and a "conflict" or "failed check" marker came before it with no "plan ready" marker between: answer the findings and fix the break in one round. Take the conflict or the failed check as one more finding. Read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is a verdict that requests changes: read `ai-sdlc/responsibilities/plan/answer-plan-findings.md`.
- When it is "red ready" or "green ready": a review sent the issue back to plan and posted its finding only on the PR. Read the newest review of the PR, its inline comments too (`pulls/<pr>/comments`), and take its critical finding as the plan gap. A comment that is no marker, for example a desk note, does not change this route. Read `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`.
- Otherwise: read `ai-sdlc/routes/in-plan-by-kind-of-issue.md`.

</switch>
