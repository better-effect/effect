# Queue a PR

- `gh pr merge <pr> -R $R --auto --match-head-commit <head sha>`.
- The queue refuses `--squash`.
- The queue runs the full check and merges or ejects the PR.
