# Release a claim

<when>

- Your work on the item ended, or you are blocked, or you stop.

</when>

<do>

- Delete the claim.
- Post the <fact>tracker.markers:released</fact> marker with its reason.
- Blocked by another issue: add that issue to the "Depends on" line of the item, so that the item leaves the pick.
- Remove your worktree.

</do>

<do-not>

- Do not delete the work branch.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/worktree.md`

</knowledge>
