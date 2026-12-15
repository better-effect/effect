# Check the form of the tests

<when>

- You review tests.

</when>

<contract>

- outputs: finding: each comment that the rules do not allow, each stub with logic, and each changed file outside the RED scope of the plan.
- judgment: model: whether a title is in plain words, and whether a stub holds logic.

</contract>

<do>

- Check that each behaviour has one case with a title in plain words.
- Report a header comment, a feature file, or a comment that the code rules do not allow. It is a critical finding.
- Check that each stub has the planned signature and no logic.
- Check that only files from the test list of the plan changed. Run the test-scope check on the newest RED commit: the RED-SHA of this round, not the merge base and not the first test commit.
- Run the changed-lint check on the newest RED commit. It finds a header comment and other comments that the code rules do not allow, and CI runs it in the job Gates (`tools:changed-lint`). When the branch holds GREEN commits, run it on the stub tree of the failure proof (`ai-sdlc/common-knowledge/commands/test-a-project.md`), not at the head: at the head it also reports GREEN source files (#318, 14 Dec).
- A one-line addition that the check passes still needs its convention named in the hand-off.

</do>

<do-not>

- Do not report a declaration or a stub in a listed source file. Report real logic.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/red-review/check-the-rules.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/code/no-comments-in-code-tests-or-tools.md`
- `ai-sdlc/common-knowledge/commands/red-scope-check.md`
- `ai-sdlc/common-knowledge/commands/changed-lint.md`
- `ai-sdlc/common-knowledge/pipeline/red-scope.md`
- `ai-sdlc/common-knowledge/pipeline/one-line-additions.md`

</knowledge>
