# Withdraw a merge that is not ready

<when>

- The issue is in the merge state and the head is still the approved commit.
- The PR is not merge-ready any more: a check failed, a conflict came, or a thread, a comment or a formal review stands open.

</when>

<do>

- Add the effect `comment` with the marker <fact>tracker.markers:merge-withdrawn</fact>. Name the failed merge-ready checks.
- Add the effect `swap-state-label` from `merge` to `green`, with the row `merge-not-ready`. The outcome is `handed-off` with the release reason `handoff`.

</do>

<then>

- Next state: green.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/merge-ready.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
