# Finish a missed hand-off

<when>

- The issue is in red, and its newest marker is <fact>tracker.markers:tests-ready</fact>.

</when>

<contract>

- changes: label: the stage label, to red review.
- retry: read-back: the labels of the issue.

</contract>

<do>

- Add the effect `swap-state-label` from `red` to `red-review`, with the row `red-handoff-swap-repair`.
- The outcome is `handed-off` with the release reason `handoff`.

</do>

<do-not>

- Do not write or change a test. Add no new effect `comment` with a tests ready marker.

</do-not>

<then>

- Next state: red review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/team-tools/work-order.md`

</knowledge>
