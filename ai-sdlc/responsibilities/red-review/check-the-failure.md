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
- Run the spec. This step is an explicit request to run the tests. A verdict on the failure needs the output of a run, not only a read of the code.
- Keep the whole output of the run in a file, and read the result of each case from it. Do not cut the output to its last lines: the result of a case can fall outside that end. In an agent session the test runner prints a JSON report: the failed cases are under `failedTests`, each with its `fullName`.
- Check that each new case fails because a stub throws. When the branch holds GREEN commits of an earlier round, run the spec as `test-a-project.md` says for that case.
- A commit of the branch with a `feat` or `fix` subject that adds source code is a GREEN commit of an earlier round, also when the newest marker is a RED READY of a later round. Cases that pass at the head are then no stop and no finding: prove the failure on the tests commit of the earlier RED READY.
- A case that fails on an assertion, not on a throw, fails because of the stub only when its actual value is the value that the stub gives, or that the caller gives after it catches the throw (`ai-sdlc/responsibilities/red/prove-the-tests-fail.md`). Any other actual value is a critical finding.
- Report a failure from a typo, a wrong import, or an assertion that can never pass.
- An expected value that only the GREEN code gives, for example a count, a list of blocks or a digest, needs a measure. Measure it on a throwaway GREEN in a scratch worktree (ask for one with the outcome `needs-input` and the request `scratch-worktree` with the base `issue-branch`): write the GREEN edits of the plan, run the case, and discard the edits, as `ai-sdlc/responsibilities/red/accept-a-test-dispute.md` says for a new baseline. A value that differs is a critical finding.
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
