# Return a broken PR before code review

<when>

- A sweep runs.
- An issue in plan, plan review or red review has an open PR.
- A check on that PR failed, or the PR conflicts with the main branch.

</when>

<do>

- Post the "failed check" or the <fact>tracker.markers:conflict</fact> marker.
- From plan review, move the issue back to plan. From red review, move it back to red.

</do>

<then>

- Next state: plan or red. In plan, the planner fixes it in place.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
