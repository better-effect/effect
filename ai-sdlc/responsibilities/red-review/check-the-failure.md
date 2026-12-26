# Check that the failure is honest

<when>

- You review tests.

</when>

<contract>

- outputs: finding: each failure that no stub causes, each case that a wrong implementation passes, each measured value that differs, and each passing case that is no regression case.
- judgment: model: whether a stub causes a failure, and whether a wrong implementation passes a case.

</contract>

<do>

- When the newest round of the RED work answers a <fact>tracker.markers:dispute-accepted</fact> marker, skip the rest of this list. Check three things instead. The tests match the approved plan and the accepted dispute. The frozen paths equal the files of the RED commits. Each repaired case passes in the report, or fails only because GREEN is owed.
- Read `inputs/test-report.md`. The director ran each spec file that the branch changed before your order. The report holds the command, the exit code, the counts, and each failed case with its error type and message. The whole output of each run is in `inputs/test-runs/`: read it when a message is not enough, and not only its last lines. A verdict on the failure needs this report, not only a read of the code.
- For a run that the report lacks, end the turn with `needs-input` and a request `run-tests`, as `ai-sdlc/common-knowledge/commands/test-a-project.md` says.
- Check that each new case fails because a stub throws. When the plan has no stub (a bug fix, a deletion, a changed table row), the code of main is the stub: the failure is honest when its actual value is the wrong value of today that the issue or the plan names.
- A case that fails on an assertion, not on a throw, fails because of the stub only when its actual value is the value that the stub gives, or that the caller gives after it catches the throw. Any other actual value is a critical finding.
- A commit of the branch with a `feat` or `fix` subject that adds source code is a GREEN commit of an earlier round. Cases that pass at the head are then no finding: prove the failure with the second set of sections of the report, which ran on the tests commit of the earlier RED READY. Each section names its commit.
- Report a failure from a typo, a wrong import, or an assertion that can never pass.
- An expected value that only the GREEN code gives, for example a count, a list of blocks or a digest, needs a measure. Read `inputs/plan-proof.md` and `inputs/plan-proof.patch` first: the last patch that the director ran for the planner, and its report. Check that the patch matches the file list of the plan, and compare the values with the tests. To run it again, write `inputs/plan-proof.patch` in the field `patch` of a `run-tests` request. When there is no patch, or it differs from the plan, send only the GREEN edits that you need as a unified diff in that field. A value that differs is a critical finding.
- For each new case, name one wrong implementation that must fail it, as `ai-sdlc/responsibilities/red/write-failing-tests.md` says. The ready marker names the one of the author: check it, and try another. Report a case that a wrong implementation also passes, and a criterion with no case.
- An existing case that fails on a stub because of a change that the plan lists for RED is an expected failure. Report a planned RED change to a test file that the branch does not hold: GREEN cannot make it.
- Report a case that passes already, unless its name has `[regression]`, it guards behaviour that the change can break, and each new behaviour still has a failing case. A plan with regression cases only, and no new behaviour, needs no failing case.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red-review/check-the-form.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/test-a-project.md`
- `ai-sdlc/repository/knowledge/checks.md`

</knowledge>
