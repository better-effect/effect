# Set up your worktree

<when>

- You hold a claim and have no worktree for the item.
- Your run changes a file or runs a gate. A run that only reads the tracker and the PR, or changes only the tracker (a label, a comment, the issue body, a claim ref), needs no worktree, for example a merge-state run that finds the PR queued or merged, or a run that finishes a missed label swap.

</when>

<do>

- Make a worktree for the work branch, inside the main clone. Before you make it, compare the local and the remote branch of the item. The worktree knowledge file says for each case whether the worktree is on the local branch or detached on the remote branch, and which push action goes with it.
- Mark it with your run id at once (`ai-sdlc/common-knowledge/claiming/runs-and-slots.md`).
- When a worktree of the item already exists, follow the rule for it in the worktree knowledge file before you run anything. Run no command in a worktree of another run, an install too: make your own with your own name. Give each command the path of your own worktree, and check the current folder before an install: a `cd` that went wrong left a shell in the other worktree.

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
- `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`

</knowledge>
