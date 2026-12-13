# Return a PR with a failed check

<when>

- A check on the PR failed. The PR has no conflict.

</when>

<do>

- Post the <fact>tracker.markers:failed-check</fact> marker with the name of the check.
- Move the issue back to green.
- Release the claim with the reason `handoff`: GREEN has the next step (#3120, 13 Dec).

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
