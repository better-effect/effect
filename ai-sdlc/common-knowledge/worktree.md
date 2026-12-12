# Worktree

- Never work in the main checkout.
- Make your worktree inside the main clone: <action>vcs:add-worktree</action>.
- No branch `issue-<n>` exists, local or on the remote: create it from main with <action>vcs:add-worktree-new-branch</action>.
- A local branch `issue-<n>` holds commits that are not on the remote: another session made them. Do not use or delete that branch. Make a detached worktree on the remote branch with <action>vcs:add-worktree-detached</action>, and push with <action>vcs:push-detached</action>.
- Never make a second clone, a copy of the repository, or a worktree outside the main clone.
- Remove your worktree with <action>vcs:remove-worktree</action> when you finish.
- The worktree uses the pinned versions of the toolchain setup file.
- A read-only task (a question, a report) needs no worktree.

<setup>

- `ai-sdlc/setup/toolchain.md`
- `ai-sdlc/setup/vcs.md`

</setup>
