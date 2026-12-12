# Reject a test dispute

<when>

- The newest marker on the issue is "dispute".
- You read the dispute, and the test is right.

</when>

<do>

- Post the <fact>tracker.markers:dispute-rejected</fact> marker. Name the criterion that requires the test.
- Move the issue back to green.

</do>

<then>

- Next state: green.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
