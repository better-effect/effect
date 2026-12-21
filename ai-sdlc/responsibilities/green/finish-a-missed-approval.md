# Finish a missed approval

<when>

- The issue is in green, and its newest marker is a verdict that approves the PR.
- The issue is in green, and its newest marker is a <fact>tracker.markers:implementation-ready</fact> marker whose `sha=` is the head of the PR.

</when>

<do>

- Move the issue to code review (<fact>tracker.labels:swap</fact>). Read the labels back.
- Release the claim with the reason `handoff`.

</do>

<do-not>

- Do not change the code. Do not post an implementation ready marker.
- Do not move the issue to merge. Only a code reviewer moves it there, and a head that changed after the approval needs a new review.

</do-not>

<then>

- Next state: code review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/claiming/claiming-work.md`

</knowledge>
