# Withdraw a merge after a new commit

<when>

- The issue is in the merge state.
- The head of the PR is not the approved commit.

</when>

<do>

- Post the <fact>tracker.markers:merge-withdrawn</fact> marker. Name the new commit.
- Move the issue back to code review.

</do>

<then>

- Next state: code review. This wins over every other withdrawal.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
