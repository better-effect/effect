# General

- The branch is always `issue-<n>`; only an adopted PR (`ai-sdlc/responsibilities/open-pr/give-an-issue-to-a-pr.md`) keeps its own head branch. The PR title is the issue title (Conventional Commits, ST-22). The PR body starts with `Closes #<n>`.
- Tests first: a RED commit (`test(...)`), then GREEN commits. RED and GREEN are written by different agents.
- Each agent runs in its own git worktree, and every worktree is inside the main clone: `git worktree add.claude/worktrees/<name> <branch>`. Never make a second clone, a copy of the repository, or a worktree outside the main clone (a sibling folder, `/tmp`, the home folder). Remove your worktree with `git worktree remove` when you hand off. Never use `git stash`, `git reset`, `git commit --amend`, `git add -A` or a force push. Stage explicit paths and fix mistakes with a new commit.
- Versions stay at 0.1 with an `alpha` prerelease tag (`0.1.0-alpha.N`, Changesets prerelease mode) until parity with Effect. Only the release process changes a version; never bump one by hand.
