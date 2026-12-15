# Work a dogfood child

<when>

- The issue is a child of the dogfood epic.

</when>

<do>

- Run the first tool step on the target files. Commit.
- Run the agent tool step on the target files. Commit.
- Make your hand edits last, in their own commits.
- File an issue for each gap that you find in the tool.
- Put the dogfood line in the PR body, with a link to the first hand-edit commit.

</do>

<do-not>

- Do not edit by hand before both tool steps ran.

</do-not>

<then>

- The child converts a source file: `ai-sdlc/responsibilities/green/list-a-converted-source-file.md`.
- Otherwise: go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/commands/dogfood-tool-steps.md`
- `ai-sdlc/repository/knowledge/migration/convert-with-our-own-tools.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`
- `ai-sdlc/common-knowledge/tracker/tracking-issues.md`

</knowledge>
