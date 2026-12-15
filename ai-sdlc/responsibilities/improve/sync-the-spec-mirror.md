# Sync the spec mirror

<when>

- A new handoff exists, a spec on Drive changed, or a person asks.
- You hold the sync claim.

</when>

<do>

- Compare the newest handoff with the first line of the mirror. When nothing is newer, release the claim: there is no work.
- Make the sync branch in a worktree.
- Regenerate the mirror from the Drive sources, one file for each doc.
- Update the first line and the state paragraph of the mirror.

</do>

<do-not>

- Do not edit Drive.
- Do not change the content of a doc.
- Do not edit a synced file by hand.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/improve/open-the-sync-pr.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/sync/files.md`
- `ai-sdlc/common-knowledge/commands/branches.md`
- `ai-sdlc/repository/knowledge/sources.md`

</knowledge>
