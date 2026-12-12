# Worktree

- Never work in the main checkout.
- Make your worktree inside the main clone: <action>vcs:add-worktree</action>.
- Never make a second clone, a copy of the repository, or a worktree outside the main clone.
- Remove your worktree with <action>vcs:remove-worktree</action> when you finish.
- The worktree uses the pinned versions of the toolchain setup file.
- A read-only task (a question, a report) needs no worktree.

<setup>

- `ai-sdlc/setup/toolchain.md`
- `ai-sdlc/setup/vcs.md`

</setup>
