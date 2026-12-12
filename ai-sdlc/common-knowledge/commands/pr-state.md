# The state of a PR

- The merge state: `gh pr view <pr> -R $R --json mergeStateStatus`. `DIRTY` means a conflict with `main`.
- Update a branch that is behind: `gh api -X PUT repos/$R/pulls/<n>/update-branch`. Never on a branch with conflicts.
- Compare moved code: `git diff --color-moved`.
- Count without whitespace: `git diff -w`.
