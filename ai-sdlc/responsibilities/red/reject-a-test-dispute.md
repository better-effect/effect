# Reject a test dispute

<when>

- The newest marker on the issue is "dispute".
- You read the dispute, and the test is right.

</when>

<do>

- Add the effect `comment` with the marker <fact>tracker.markers:dispute-rejected</fact>. Name the criterion that requires the test.
- Add the effect `swap-state-label` from `red` to `green`, with the row `dispute-reject`. The outcome is `handed-off` with the release reason `handoff`.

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
