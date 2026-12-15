# Check a test repair

<when>

- The plan is a test repair.

</when>

<contract>

- judgment: model: whether the fix is the planned one.

</contract>

<do>

- Check that the new case of the first commit fails for the right reason. Run it in a scratch worktree at that commit (<action>vcs:add-worktree-at-commit</action>), not by a reset of your review worktree. Remove the scratch worktree after the run.
- Check that every case passes at the last commit.
- Check that the fix is the planned one.
- Or check that the one commit has the evidence that the plan names.
- Run the changed-lint check at the last commit, not on a stub tree. A test repair holds its fix on the same branch, so it has no stub tree, and CI lints the fix files too. Two runs had to guess where to run it (#3118, #358, 14 Dec).

</do>

<then>

- Next: `ai-sdlc/responsibilities/red-review/write-the-test-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/test-repair.md`

</knowledge>
