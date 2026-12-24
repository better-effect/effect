# Check that the failure is honest

<when>

- You review tests.

</when>

<contract>

- outputs: finding: each failure that no stub causes, each case that a wrong implementation passes, each measured value that differs, and each passing case that is no regression case.
- judgment: model: whether a stub causes a failure, and whether a wrong implementation passes a case.

</contract>

<do>

- When the newest round of the RED work answers a <fact>tracker.markers:dispute-accepted</fact> marker, skip the rest of this list. The stub rules below do not apply. Check two things instead. First, the tests match the approved plan and the accepted dispute. Second, the frozen paths equal the files of the RED commits.
- Read `inputs/test-report.md`. The director ran each spec file that the branch changed, one by one, before your order. For each spec the report holds the command, the exit code, the counts, and each failed case with its full name, error type and message. The whole output of each run is in `inputs/test-runs/`. A verdict on the failure needs this report, not only a read of the code. Run no test yourself.
- Read the result of each case from the report and, when a message is not enough, from the whole log of the run. Do not judge from the last lines of a log: the result of a case can fall outside that end.
- For a run that the report lacks, ask the director: end the turn with the outcome `needs-input` and a request `run-tests` (the spec paths; `at` for a commit of the branch or for the head of your worktree, `base` for a scratch worktree of a base, `patch` for edits that the director applies in a scratch worktree first). The director runs each spec and answers with `inputs/test-report-r<round>.md` and the logs in `inputs/test-runs/`.
- Check that each new case fails because a stub throws. When the branch holds GREEN commits of an earlier round, the report has a second set of sections that the director ran on the tests commit of the earlier RED READY (`ai-sdlc/common-knowledge/commands/test-a-project.md`). Each section names the commit that it ran on.
- A commit of the branch with a `feat` or `fix` subject that adds source code is a GREEN commit of an earlier round, also when the newest marker is a RED READY of a later round. Cases that pass at the head are then no stop and no finding: prove the failure with the sections that ran on the tests commit of the earlier RED READY.
- A case that fails on an assertion, not on a throw, fails because of the stub only when its actual value is the value that the stub gives, or that the caller gives after it catches the throw (`ai-sdlc/responsibilities/red/prove-the-tests-fail.md`). Any other actual value is a critical finding.
- Report a failure from a typo, a wrong import, or an assertion that can never pass.
- An expected value that only the GREEN code gives, for example a count, a list of blocks or a digest, needs a measure. Read `inputs/plan-proof.md` and `inputs/plan-proof.patch` first: they hold the last patch that the director ran for the planner, and the report of that run. Check that the patch matches the file list of the plan, and compare the values of the report with the tests. When the report does not show the value, or the patch differs from the plan, write only the GREEN edits that you need as a unified diff, and send it in a `run-tests` request with the field `patch` and the specs of the case. To run the patch of the planner as it is, write `inputs/plan-proof.patch` in the field `patch`. The director applies the patch in a scratch worktree through the version control tool, runs the specs there, and discards the scratch worktree at the end of the run, as `ai-sdlc/responsibilities/red/accept-a-test-dispute.md` says for a new baseline. A value that differs is a critical finding.
- Report a case that a wrong implementation also passes: a partial match on a message, one example that meets two rules at once, or a criterion with no case.
- An existing case that fails on a stub because of a change that the plan lists for RED is an expected failure. Report a planned RED change to a test file that the branch does not hold: GREEN cannot make it.
- Report a case that passes already, unless it is marked as a regression case, guards behaviour that the change can break, and each new behaviour still has a failing case.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red-review/check-the-form.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/test-a-project.md`
- `ai-sdlc/repository/knowledge/checks.md`

</knowledge>
