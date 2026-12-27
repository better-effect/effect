# Sync the spec mirror

<when>

- A new handoff exists, a spec on Drive changed, or a person asks.
- No PR of a `sync/` branch is open: one sync runs at a time.

</when>

<do>

- Compare the newest handoff with the first line of the mirror. When nothing is newer, there is no work: go back to your task.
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

- `ai-sdlc/repository/knowledge/sources.md`
- `ai-sdlc/common-knowledge/commands/branches.md`

</knowledge>
