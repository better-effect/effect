# Set up your worktree

<when>

- You hold a claim and have no worktree for the item.
- Your run changes a file or runs a gate. A run that only reads the tracker and the PR, or changes only the tracker (a label, a comment, a claim ref), needs no worktree, for example a merge-state run that finds the PR queued or merged, or a run that finishes a missed label swap.

</when>

<do>

- When you continue a paused claim of your slot, find the worktree of the paused run as the section "The worktree of a run" of `ai-sdlc/common-knowledge/claiming/runs-and-slots.md` says (#255).
- A red review or a code review changes no branch: make a detached worktree at the remote branch of the PR with <action>vcs:add-worktree-detached</action>. Do not check out the local branch `issue-<n>` for a review, also not to look first (#3135).
- Otherwise make a worktree for the work branch, inside the main clone. Before you make it, compare a local branch `issue-<n>` with the remote branch, as `ai-sdlc/common-knowledge/worktree.md` says. A local branch with a commit that is not on the remote belongs to another session: do not use, push or delete it, make a detached worktree on the remote branch, and name the branch and its commit in your trace note. A run on #2235 found such a commit and had no rule in this file (14 Dec).
- Mark it with your run id at once: <action>vcs:mark-worktree-run</action>. Mark only a worktree that this run made, or the worktree of a paused run of your slot after its mark proved it. Before you write a mark into a worktree that already exists, read its mark with <action>vcs:read-worktree-run</action>. Never write over the mark of another run (#3165). The mark is the file `run-id` in the admin folder of the worktree, not a file in the tree. Do not look for it by a path: the action finds the folder. Read the mark with <action>vcs:read-worktree-run</action> (`ai-sdlc/common-knowledge/claiming/runs-and-slots.md`) (#1538, #426).
- When a worktree of the item already exists, follow the rule for it in the worktree knowledge file before you run anything. Run no command in a worktree of another run, an install too: make your own with your own name. Give each command the path of your own worktree, and check the current folder before an install: a `cd` that went wrong left a shell in the other worktree. A run on #882 ran an install in the worktree of another run (14 Dec).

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
