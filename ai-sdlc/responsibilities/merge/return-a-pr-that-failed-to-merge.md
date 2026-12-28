# Return a PR that failed to merge

<when>

- The merge check failed, the PR has a conflict, or the queue ejected the PR.

</when>

<do>

- Add the effect `comment` with the marker for the cause: "merge check failed", "conflict" or "queue ejected".
- Add the effect `swap-state-label` from `merge` to `green`, with the row `merge-return`.
- The outcome is `handed-off` with the release reason `handoff`. Green is the work of an author, and the pick tool gives the item to the next author.

</do>

<then>

- Next state: green.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/queue-state.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
