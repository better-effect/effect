# Return a PR that failed to merge

<when>

- The merge check failed, the PR has a conflict, or the queue ejected the PR.

</when>

<do>

- Post the marker for the cause: "merge check failed", "conflict" or "queue ejected".
- Move the issue back to green.
- Release the claim with the reason `handoff`. Do not move your claim ref or your claim marker to green: green is the work of an author, and the pick tool gives the item to the next author.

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
