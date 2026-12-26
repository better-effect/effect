# Retry the queue

<when>

- The queue ejected the PR for a reason outside the PR, as `ai-sdlc/common-knowledge/review/queue-state.md` says.
- The head did not change. It is the first ejection of this head.

</when>

<do>

- Queue the PR again: add the effect `queue-pr`. No input shows the other entries of the queue, so do not wait for an empty queue.
- Add the effect `comment` with the marker <fact>tracker.markers:queue-retry</fact> and the reason. This is the row `merge-retry`. The outcome is `handed-off` with the release reason `waiting`: the queue does the merge.

</do>

<then>

- Next state: merge.
- A second ejection of the same head: `ai-sdlc/responsibilities/merge/return-a-pr-that-failed-to-merge.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/queue-state.md`
- `ai-sdlc/common-knowledge/commands/queue-a-pr.md`

</knowledge>
