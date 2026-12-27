# Check the standards of the code

<when>

- You review code.

</when>

<do>

- Review each changed file as a whole against the standards and the rows of the issue.
- Check each acceptance criterion against the code, not against the PR description.
- Check that each new API, error and lint message passes the test "an agent can read it".
- Report a shim that only avoids a break.
- Check that the old shape of the backbone is gone. Compare each type that the backbone section of the plan names with its final type, in the code and in the API report. An old shape that is left is a critical finding.
- Report a changed API report without a changeset.
- Report a new public export without its doc page and a sample that runs. It is a critical finding.
- Report a recipe that rebuilds what the platform provides.
- Report a lint exception at the configuration level. An exception is an inline disable with a reason.

</do>

<do-not>

- Do not report a break of existing callers. It is allowed.

</do-not>

<then>

- Next: `ai-sdlc/repository/steps/code-review.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/sources.md`
- `ai-sdlc/common-knowledge/planning/names-an-agent-can-read.md`
- `ai-sdlc/repository/knowledge/code.md`
- `ai-sdlc/repository/knowledge/scope.md`

</knowledge>
