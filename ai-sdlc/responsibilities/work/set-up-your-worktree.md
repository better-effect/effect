# Set up your worktree

<when>

- You hold a claim and have no worktree for the item.
- Your run changes a file or runs a gate. A run that only reads the tracker and the PR, or changes only the tracker (a label, a comment, a claim ref), needs no worktree, for example a merge-state run that finds the PR queued or merged, or a run that finishes a missed label swap.

</when>

<do>

- Make a worktree for the work branch, inside the main clone.

</do>

<do-not>

- Do not work in the main checkout.
- Do not make a second clone.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/worktree.md`
- `ai-sdlc/common-knowledge/commands/branches.md`
- `ai-sdlc/common-knowledge/claiming/worktree-and-pull-request-flow.md`

</knowledge>
