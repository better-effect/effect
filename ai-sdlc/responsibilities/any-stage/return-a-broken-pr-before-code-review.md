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
- Do not return an issue in plan or plan review for a failed check when the issue has a "tests ready" marker (`RED READY`). Its PR holds the RED tests, and they fail until GREEN pushes. The planner cannot fix them, so a return only starts the loop again. A conflict still returns it, with the exception below.
- Do not return an issue in plan review for a conflict when a PLAN READY marker is newer than the newest conflict marker, and <action>vcs:list-merge-conflicts</action> lists no file that the plan does not name. That plan already writes how RED resolves each conflicting file, and a plan cannot merge main. The plan reviewer checks the resolution. The sweep returned #337 to plan five times for the same conflict, once 13 minutes after round 8 named its resolution (13-14 Dec).
- Do not return an issue in plan review for a failed check when a PLAN READY marker is newer than the newest "failed check" marker, and the plan names that check as expected. The plan reviewer checks that the plan covers each failed check and each conflicting file of the PR; a check or a file that the plan does not name is a critical finding.

</do-not>

<then>

- Next state: plan or red. In plan, the planner amends the plan in place (`ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md`).
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
