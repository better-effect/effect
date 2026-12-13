# Accept a test dispute

<when>

- The newest marker on the issue is "dispute".
- You read the dispute, and the test is wrong.

</when>

<do>

- Check that the plan lists each file that the repair changes for RED. When the repair needs a file that the approved plan does not list, red-scope refuses the push. Do not push it: report a plan gap as `ai-sdlc/responsibilities/green/report-a-plan-gap.md` says, and skip the rest of this list.
- Push a new test commit that repairs the test.
- Post the <fact>tracker.markers:dispute-accepted</fact> marker and the <fact>tracker.markers:tests-ready</fact> marker.
- Move the issue to red review (<fact>tracker.labels:swap</fact>).
- Do not write or change the `RED-SHA` line of the PR body. Only the test review writes it. Until then the frozen check fails on the old `RED-SHA`: that failure is expected, and it is not yours to fix.

</do>

<then>

- Next state: red review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
