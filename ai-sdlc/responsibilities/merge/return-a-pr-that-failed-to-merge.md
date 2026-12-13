# Return a PR that failed to merge

<when>

- The merge check failed, the PR has a conflict, or the queue ejected the PR.

</when>

<do>

- Post the marker for the cause: "merge check failed", "conflict" or "queue ejected".
- Move the issue back to green.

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
