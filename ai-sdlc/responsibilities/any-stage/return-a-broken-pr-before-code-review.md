# Return a broken PR before code review

<when>

- A sweep runs.
- An issue in plan or plan review has an open PR, and a check on that PR failed or the PR conflicts with the main branch.
- Or an issue in red review has an open PR that conflicts with the main branch.

</when>

<do>

- Post the "failed check" or the <fact>tracker.markers:conflict</fact> marker.
- From plan review, move the issue back to plan. From red review, move it back to red.

</do>

<do-not>

- Do not return an issue in red review for a failed check. The RED tests fail on purpose, and `frozen-tests` fails until red review writes the `RED-SHA` line. The red reviewer reads each failed check of the RED head.
- Do not return an issue in plan or plan review for a failed check when the issue has a "tests ready" marker (`RED READY`). Its PR holds the RED tests, and they fail until GREEN pushes. The planner cannot fix them, so a return only starts the loop again. A conflict still returns it.

</do-not>

<then>

- Next state: plan or red. In plan, the planner amends the plan in place (`ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`).
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
