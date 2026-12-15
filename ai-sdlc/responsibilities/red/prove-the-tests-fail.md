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
- Check that the type check, the lint and the format check pass. The lint is the lint of each affected project, as the pre-push hook runs it. The commit hook lints only the staged files, and a stub can make an untouched file of the project fail.
- Run the test-scope check. Keep its result for the PR body.
- These checks belong to this step, also when the plan names no command for them. The knowledge files below give the commands. Do not go on to the hand-off until each one ran and passed. A RED READY without them leaves the work to red review, which returns it.
- A count that the plan measured on an older base, for example of the rules of a preset: when main changed that count since, take the value of main now, and add the change of the plan to it. Do not pin the number of the plan as it is. The same holds for a digest that a spec prints: take the value that the spec prints on the merged tree with the stub.
- Mark a case that passes already as a regression case.
- A change that the plan lists for RED can make existing cases fail on a stub, for example a test support file that switches its import to the stubbed module. Make the change at RED as planned. Those cases are expected failures: GREEN makes them pass. List them in the hand-off as "passed before, fails on the stub". Do not move the change to GREEN: GREEN cannot change a frozen test file.
- Tests from an earlier RED READY: change them only where the plan changed them. With no change, the hand-off posts RED READY again with the next round and the same sha. No new commit is needed.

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
- `ai-sdlc/repository/knowledge/commands/spec-files.md`

</knowledge>
