# Return a PR with a conflict

<when>

- The PR conflicts with the main branch.

</when>

<do>

- Post the <fact>tracker.markers:conflict</fact> marker.
- Move the issue back to green.
- Release the claim.

</do>

<then>

- Next state: green. A conflict wins over a failed check.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/commands/pr-state.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
