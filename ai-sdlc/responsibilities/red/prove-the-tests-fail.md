# Prove that the tests fail

<when>

- The spec and the stubs are written.
- Or a plan verdict approved a plan whose tests are on the branch already, from an earlier RED READY.

</when>

<contract>

- changes: artifact: the RED changes of the plan and the regression marks of cases, on the work branch.
- outputs: result: the failing cases, the gate results and the test-scope result, for the PR body.
- retry: read-back: the files of your worktree before a second write.

</contract>

<do>

- Run the tests of the project. Each new case must fail because of a stub. When the branch holds GREEN commits of an earlier round, run them as `test-a-project.md` says for that case. Cases that pass at the branch head because GREEN code is there are no stop: the run on the earlier tests commit is the proof, and the hand-off posts RED READY.
- Check that the type check, the lint and the format check pass. The lint is the lint of each affected project, as the pre-push hook runs it. The commit hook lints only the staged files, and a stub can make an untouched file of the project fail: #3165 found 6 errors in 4 untouched files (14 Dec).
- Run the test-scope check. Keep its result for the PR body.
- These checks belong to this step, also when the plan names no command for them. The knowledge files below give the commands. Do not go on to the hand-off until each one ran and passed. A RED READY without them leaves the work to red review, which returns it.
- A count that the plan measured on an older base, for example of the rules of a preset: when main changed that count since, take the value of main now, and add the change of the plan to it. Do not pin the number of the plan as it is. The same holds for a digest that a spec prints: take the value that the spec prints on the merged tree with the stub. A RED run on #3119 had to guess both (14 Dec).
- A case can fail on an assertion and not on a throw: the code under test catches the throw of the stub, or the stub returns a value. It fails because of the stub when the actual value of the failure is the value that the stub gives, or the value that its caller gives after it catches the throw. Any other actual value is a wrong expectation: fix the case. List each assertion failure in the proof with its actual value and its cause (#3165).
- Mark a case that passes already as a regression case.
- A change that the plan lists for RED can make existing cases fail on a stub, for example a test support file that switches its import to the stubbed module. Make the change at RED as planned. Those cases are expected failures: GREEN makes them pass. List them in the hand-off as "passed before, fails on the stub". Do not move the change to GREEN: GREEN cannot change a frozen test file. A RED run kept the old import and moved the switch to GREEN (#1158, 13 Dec).
- Tests from an earlier RED READY: change them only where the plan changed them. With no change, the hand-off posts RED READY again with the next round. No new commit is needed. Its `sha` is the remote head that <action>vcs:read-remote-head</action> prints, as `ai-sdlc/responsibilities/red/hand-off-failing-tests.md` says. When a merge of main came after the earlier marker, that head is the merge commit, not the sha of the earlier marker or of the plan. A run on #2235 had to choose between the two (14 Dec).

</do>

<do-not>

- Do not accept a failure from a compile error or a broken import.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/red/check-your-claim-before-a-push.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/test-a-project.md`
- `ai-sdlc/common-knowledge/commands/red-scope-check.md`
- `ai-sdlc/common-knowledge/commands/spec-files.md`

</knowledge>
