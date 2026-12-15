# Check the standards of the code

<when>

- You review code.

</when>

<do>

- Review each changed file as a whole against the standards and the rows of the issue.
- Check each acceptance criterion against the code, not against the PR description.
- Check that each new API, error and lint message passes the test "an agent can read it".
- Report a shim that only avoids a break.
- Report a changed API report without a changeset.
- Report a new public export without its doc page and a sample that runs. It is a critical finding.
- Report a recipe that rebuilds what the platform provides.
- Report a lint exception at the configuration level. An exception is an inline disable with a reason.

</do>

<do-not>

- Do not report a break of existing callers. It is allowed.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/code-review/check-the-migration.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/standards.md`
- `ai-sdlc/common-knowledge/planning/names-an-agent-can-read.md`
- `ai-sdlc/repository/knowledge/code/ai-first.md`
- `ai-sdlc/repository/knowledge/code/clean-room.md`
- `ai-sdlc/repository/knowledge/code/doc-blocks-and-examples.md`
- `ai-sdlc/repository/knowledge/code/every-decision-is-enforced.md`
- `ai-sdlc/repository/knowledge/code/general.md`
- `ai-sdlc/repository/knowledge/code/languages.md`
- `ai-sdlc/repository/knowledge/code/naming-rule.md`
- `ai-sdlc/repository/knowledge/code/no-as-type-assertions.md`
- `ai-sdlc/repository/knowledge/code/no-comments-in-code-tests-or-tools.md`
- `ai-sdlc/repository/knowledge/code/no-wildcard-module-syntax-anywhere.md`
- `ai-sdlc/repository/knowledge/code/tests-have-no-bdd-text.md`
- `ai-sdlc/repository/knowledge/code/the-word-adapter.md`
- `ai-sdlc/repository/knowledge/code/third-party-packages.md`
- `ai-sdlc/repository/knowledge/code/where-code-and-prose-live.md`
- `ai-sdlc/repository/knowledge/scope/breaking-changes-are-allowed.md`

</knowledge>
