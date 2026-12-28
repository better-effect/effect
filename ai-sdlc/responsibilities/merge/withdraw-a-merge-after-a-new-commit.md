# Withdraw a merge after a new commit

<when>

- The issue is in the merge state.
- The head of the PR is not the approved commit.

</when>

<do>

- Add the effect `comment` with the marker <fact>tracker.markers:merge-withdrawn</fact>. Name the new commit.
- Add the effect `swap-state-label` from `merge` to `code-review`, with the row `merge-new-head`. The outcome is `handed-off` with the release reason `handoff`.

</do>

<then>

- Next state: code review. This wins over every other withdrawal.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
