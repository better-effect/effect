# Release a claim

<when>

- Your work on the item ended, or you are blocked.

</when>

<do>

- Delete the claim.
- Post the <fact>tracker.markers:released</fact> marker with its reason.
- Blocked by another issue: add that issue as a dependency of the item with <action>tracker:add-dependency</action>, so that the item leaves the pick.
- Remove your worktree.

</do>

<do-not>

- Do not delete the work branch.
- Do not release a claim only because your run ends. Keep the claim. The next run of your slot continues the item.
- When the newest marker is another worker's live claim, delete only your own claim ref and post no released marker; see `ai-sdlc/common-knowledge/claiming/claiming-work.md`.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/worktree.md`

</knowledge>
