# Update a branch that is behind

<when>

- A sweep runs.
- A pushed PR is behind the main branch and has no conflict.

</when>

<contract>

- changes:
  - merge: main into the branch of a pushed PR that is behind and has no conflict, with no hand edit.
- retry: read-back: the remote head of the branch before a second merge.

</contract>

<do>

- Update the branch of the PR. The pr-care job does this step with code, for a PR in green that is more than 50 commits behind, once in 24 hours.

</do>

<do-not>

- Do not update a branch that has a conflict. A conflict stays with the author.
- Do not update a branch whose issue is in red review, code review or merge. A new head has no verdict, and the merge queue tests the PR on top of the main branch. One PR was approved five times and merged with main six times before it merged.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/pr-state.md`

</knowledge>
