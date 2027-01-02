# Retry the queue

<when>

- The queue ejected the PR for a reason outside the PR, as `ai-sdlc/common-knowledge/review/queue-state.md` says.
- The head did not change. It is the first ejection of this head.
- No comment of the main-care job on the PR names an open issue as the cause of the newest ejection, or the "do" section says what to do with it.

</when>

<do>

- When a comment of the main-care job names an open issue as the cause of the newest ejection, do not queue the PR. Add the effect `add-dependency` for that issue. The outcome is `blocked`. The issue stays in the merge state. After the repair the job queues the PR again when it has the right `queue-again`. Without that right the item comes back to the pick when the other issue closes, and this file applies again. Do no other step.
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
