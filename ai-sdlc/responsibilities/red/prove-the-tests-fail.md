# Prove that the tests fail

<when>

- The spec and the stubs are written.
- Or a plan verdict approved a plan whose tests are on the branch already, from an earlier RED READY.

</when>

<contract>

- changes: artifact: the RED changes of the plan and the regression marks of cases, on the work branch.
- outputs: result: the failing cases and the expected failures, for the PR body and the hand-off.
- retry: read-back: the files of your worktree before a second write.

</contract>

<do>

- End the turn with `needs-input` and a `run-tests` request for the changed specs. Read the report. When the branch holds GREEN commits of an earlier round, ask for the run on the earlier tests commit, as `ai-sdlc/common-knowledge/commands/test-a-project.md` says. That run is the proof, also when the cases pass at the branch head.
- Each new case must fail because of a stub. When the change needs no stub (a bug fix, a deletion, a changed table row), the code of main is the stub: the actual value of the failure is the wrong value of today that the issue or the plan names.
- A case can fail on an assertion and not on a throw. It fails because of the stub when the actual value is the value that the stub gives, or that its caller gives after it catches the throw. Any other actual value is a wrong expectation: fix the case. List each one with its actual value and its cause.
- A case that stops on a throw did not reach its assertion, so the report shows no wrong fixture and no wrong expected value. Read each such case on from the stub with the behaviour of the plan: each import, path, key and argument exists, the set-up comes before its use, and the planned code gives the expected value. Fix a case that the planned code cannot pass, or report a plan gap.
- Measure a value that only GREEN code gives (a count, a digest, a generated text): send a `run-tests` request whose `patch` holds the smallest GREEN edits of the plan, and commit only the value. Do not copy the number of the plan: main can have changed it.
- Ask for no other run, except one that the plan names. A stub can make an untouched file fail the lint: fix that file when the follow-up names it.
- Set the tag from the last report. A case that you added or changed and that passes has `[regression]` just after its id. A case that fails has no such tag. When each case of the plan passes, tag each one and leave `expectedRedFailures` false.
- A change that the plan lists for RED can make existing cases fail on a stub. Make it at RED: GREEN cannot change a frozen test file. List those cases in the hand-off as "passed before, fails on the stub".
- Tests from an earlier RED READY: change them only where the plan changed them. With no change, the hand-off posts RED READY again with the next round and needs no new commit.

</do>

<do-not>

- Do not accept a failure from a compile error or a broken import.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/red/commit-the-tests.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/test-a-project.md`
- `ai-sdlc/repository/knowledge/checks.md`

</knowledge>
