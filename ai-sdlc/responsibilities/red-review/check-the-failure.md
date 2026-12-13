# Check that the failure is honest

<when>

- You review tests.

</when>

<do>

- Run the spec. This step is an explicit request to run the tests. A verdict on the failure needs the output of a run, not only a read of the code.
- Check that each new case fails because a stub throws. When the branch holds GREEN commits of an earlier round, run the spec as `test-a-project.md` says for that case.
- Report a failure from a typo, a wrong import, or an assertion that can never pass.
- Report a case that a wrong implementation also passes: a partial match on a message, one example that meets two rules at once, or a criterion with no case.
- An existing case that fails on a stub because of a change that the plan lists for RED is an expected failure. Report a planned RED change to a test file that the branch does not hold: GREEN cannot make it.
- Report a case that passes already, unless it is marked as a regression case, guards behaviour that the change can break, and each new behaviour still has a failing case.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red-review/check-the-form.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/test-a-project.md`
- `ai-sdlc/common-knowledge/commands/spec-files.md`

</knowledge>
