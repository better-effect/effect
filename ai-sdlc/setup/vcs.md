# Setup: version control

- Version control is Git.

<actions>

- `vcs.fetch`: `git fetch origin`
- `vcs.stand-on-main`: `git fetch origin && git checkout --detach origin/main`
- `vcs.merge-base`: `git merge-base origin/main HEAD`
- `vcs.merge-main`: `git merge origin/main`
- `vcs.add-worktree`: `git worktree add .worktrees/<name> <branch>`
- `vcs.remove-worktree`: `git worktree remove <path>`
- `vcs.push-branch`: `git push origin issue-<n>`
- `vcs.read-attribute`: `git check-attr linguist-generated -- <path>`
- `vcs.diff-without-whitespace`: `git diff -w`
- `vcs.diff-moved`: `git diff --color-moved`
- `vcs.fetch-clean-room-reference`: `git clone --filter=blob:none https://github.com/Effect-TS/effect.git ai-plans/upstream/effect-src && git -C ai-plans/upstream/effect-src checkout 713030eef4e7151d84fde7cdd122917988b2bae9`
- `vcs.stash`: `git stash` Forbidden.
- `vcs.reset`: `git reset` Forbidden.
- `vcs.amend`: `git commit --amend` Forbidden.
- `vcs.stage-all`: `git add -A` Forbidden.
- `vcs.commit-without-hooks`: `git commit -n` Forbidden. So are `--no-verify` and `HUSKY=0`.

</actions>
