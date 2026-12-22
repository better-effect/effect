# Check a test repair

<when>

- The plan is a test repair.

</when>

<contract>

- judgment: model: whether the fix is the planned one.

</contract>

<do>

- Check that the new case of the first commit fails for the right reason. Run it in a scratch worktree (ask for one with the outcome `needs-input` and the request `scratch-worktree` with the base `issue-branch`) detached at that commit, not by a reset of your review worktree.
- Check that every case passes at the last commit.
- Check that the fix is the planned one.
- Or check that the one commit has the evidence that the plan names.
- The runner ran the changed-lint check on the last commit before the push. Do not run it again.

</do>

<then>

- The tests changed a public declaration: `ai-sdlc/responsibilities/red-review/check-a-changed-api-report.md`.
- Otherwise: `ai-sdlc/responsibilities/red-review/write-the-test-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/test-repair.md`

</knowledge>
