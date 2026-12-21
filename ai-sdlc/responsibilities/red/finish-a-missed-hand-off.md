# Finish a missed hand-off

<when>

- The issue is in red, and its newest marker is <fact>tracker.markers:tests-ready</fact>.

</when>

<contract>

- changes: label: the stage label, to red review.
- retry: read-back: the labels of the issue.

</contract>

<do>

- Swap `stage:red` to `stage:red-review` with <action>tracker:swap-state-label</action>. Read the labels back.
- Release the claim with the reason `handoff`.

</do>

<do-not>

- Do not write or change a test. Do not post a new tests ready marker.

</do-not>

<then>

- Next state: red review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/claiming/claiming-work.md`

</knowledge>
