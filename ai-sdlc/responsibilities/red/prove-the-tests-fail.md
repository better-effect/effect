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

- Ask the director to run the tests of the project: end the turn with the outcome `needs-input` and a request `run-tests` (the spec paths; `at` for a commit of the branch or for the head of your worktree, `base` for a scratch worktree of a base, `patch` for edits that the director applies in a scratch worktree first). The director runs each spec and answers with `inputs/test-report-r<round>.md` and the logs in `inputs/test-runs/`. Each new case must fail because of a stub. When the branch holds GREEN commits of an earlier round, ask for the run on the earlier tests commit as `test-a-project.md` says for that case. Cases that pass at the branch head because GREEN code is there are no stop: the run on the earlier tests commit is the proof, and the hand-off posts RED READY.
- Ask for no other run in this step. The runner runs the type check, the lint, the format check, the test-scope check and the other gates before the push (`ai-sdlc/common-knowledge/gates/before-every-push.md`). It sends each failure back as a follow-up with its log. A stub can make an untouched file of the project fail the lint: fix that file when the follow-up names it.
- A count that the plan measured on an older base, for example of the rules of a preset: when main changed that count since, take the value of main now, and add the change of the plan to it. Do not pin the number of the plan as it is. The same holds for a digest that a spec prints: take the value that the spec prints on the merged tree with the stub.
- A case can fail on an assertion and not on a throw: the code under test catches the throw of the stub, or the stub returns a value. It fails because of the stub when the actual value of the failure is the value that the stub gives, or the value that its caller gives after it catches the throw. Any other actual value is a wrong expectation: fix the case. List each assertion failure in the proof with its actual value and its cause.
- Mark a case that passes already as a regression case.
- A change that the plan lists for RED can make existing cases fail on a stub, for example a test support file that switches its import to the stubbed module. Make the change at RED as planned. Those cases are expected failures: GREEN makes them pass. List them in the hand-off as "passed before, fails on the stub". Do not move the change to GREEN: GREEN cannot change a frozen test file.
- Tests from an earlier RED READY: change them only where the plan changed them. With no change, the hand-off posts RED READY again with the next round. No new commit is needed. Its `sha` is the remote head that <action>vcs:read-remote-head</action> prints, as `ai-sdlc/responsibilities/red/hand-off-failing-tests.md` says. When a merge of main came after the earlier marker, that head is the merge commit, not the sha of the earlier marker or of the plan.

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
