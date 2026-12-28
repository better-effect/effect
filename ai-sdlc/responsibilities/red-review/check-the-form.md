# Check the form of the tests

<when>

- You review tests.

</when>

<contract>

- outputs: finding: each comment that the rules do not allow, each stub with logic, each test that uses an old shape, and each changed file outside the RED scope of the plan.
- judgment: model: whether a title is in plain words, and whether a stub holds logic.

</contract>

<do>

- Check that each behaviour has one case with a title in plain words.
- Report a header comment, a feature file, or a comment that the code rules do not allow. It is a critical finding.
- Check that each stub has the planned signature and no logic.
- Check that each changed type takes both shapes only as the plan says, and that the plan names the final type. Report a test, a helper or a fixture that still uses the old shape: it is a critical finding, because GREEN removes that shape and cannot edit a frozen path.
- Check that only files from the test list of the plan changed: `inputs/files-changed.txt` and `inputs/diff.patch`. They hold the whole branch against main. `inputs/red-commit.patch` holds the diff of the newest RED commit alone. When the branch holds GREEN commits of an earlier round, a planned GREEN file in the list is no finding.
- The runner ran the test-scope check and the changed-lint check on the head that the RED READY marker names, and pushed only after both passed. Do not run either check. Read the diff for what a check cannot judge: a comment that is no header but breaks a code rule, and a file that the plan does not list.
- A one-line addition that the runner passed still needs its convention named in the hand-off.

</do>

<do-not>

- Do not report a declaration or a stub in a listed source file. Report real logic.

</do-not>

<then>

- Next: `ai-sdlc/repository/steps/red-review.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/code.md`
- `ai-sdlc/repository/knowledge/checks.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/repository/knowledge/stubs.md`
- `ai-sdlc/common-knowledge/pipeline/one-line-additions.md`

</knowledge>
