# Prove that the tests fail

<when>

- The spec and the stubs are written.
- Or a plan verdict approved a plan whose tests are on the branch already, from an earlier RED READY.

</when>

<do>

- Run the tests of the project. Each new case must fail because of a stub. When the branch holds GREEN commits of an earlier round, run them as `test-a-project.md` says for that case. Cases that pass at the branch head because GREEN code is there are no stop: the run on the earlier tests commit is the proof, and the hand-off posts RED READY.
- Check that the type check, the lint and the format check pass.
- Run the test-scope check. Keep its result for the PR body.
- These checks belong to this step, also when the plan names no command for them. The knowledge files below give the commands. Do not go on to the hand-off until each one ran and passed. A RED READY without them leaves the work to red review, which returns it.
- Mark a case that passes already as a regression case.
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
- `ai-sdlc/common-knowledge/commands/spec-files.md`

</knowledge>
