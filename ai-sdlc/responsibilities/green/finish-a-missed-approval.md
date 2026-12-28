# Finish a missed approval

<when>

- The issue is in green, and its newest marker is a verdict that approves the PR.
- The issue is in green, and its newest marker is a <fact>tracker.markers:implementation-ready</fact> marker whose `sha=` is the head of the PR.

</when>

<do>

- When the newest marker is a verdict that approves: add the effect `swap-state-label` from `green` to `code-review`, with the row `approval-swap-repair`.
- When the newest marker is a <fact>tracker.markers:implementation-ready</fact> marker for the head: add the effect `swap-state-label` from `green` to `code-review`, with the row `green-handoff-swap-repair`.
- The outcome is `handed-off` with the release reason `handoff`.

</do>

<do-not>

- Do not change the code. Add no effect `comment` with an implementation ready marker.
- Do not move the issue to merge. Only a code reviewer moves it there, and a head that changed after the approval needs a new review.

</do-not>

<then>

- Next state: code review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/team-tools/work-order.md`

</knowledge>
