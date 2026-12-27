# Check a test repair

<when>

- The plan is a test repair.

</when>

<contract>

- judgment: model: whether the fix is the planned one.

</contract>

<do>

- Check that the new case of the first commit fails for the right reason. Ask for a run at that commit with a `run-tests` request and `at` set to it: the director runs the spec in a scratch worktree detached at that commit and writes the report.
- Check in `inputs/test-report.md` that every case passes at the last commit.
- Check that the fix is the planned one.
- Or check that the one commit has the evidence that the plan names. Send a broken source as the `patch` of a `run-tests` request.
- The runner pushed only after its lint gate passed on the last commit. `inputs/gate-logs/` holds the log when that run was on this machine. Do not ask for it when it is missing.

</do>

<then>

- The tests changed a public declaration: `ai-sdlc/responsibilities/red-review/check-a-changed-api-report.md`.
- Otherwise: `ai-sdlc/responsibilities/red-review/write-the-test-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/test-repair.md`

</knowledge>
