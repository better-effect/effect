# Branches and claims

- The work branch: `issue-<n>`.
- A claim: the ref `claim/<state>-<n>`.
- The first claim of the tests is the ref `claim/red-<n>` too. Make the branch `issue-<n>` after that claim. The branch is not a claim.
- The sync branch: `sync/<handoff>-<date>`. The sync claim: `claim/sync-0`.
- The retired merge lock: `claim/merge-0`. Delete it when it exists.
- List the claim refs: <action>tracker:list-claims</action>.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
