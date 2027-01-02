# Work a dogfood child

<when>

- The issue is a child of the dogfood epic.

</when>

<do>

- The director runs the first tool step on the target files. Put its output into the patch of your `change`. Commit.
- The director runs the agent tool step on the target files. Put its output into the patch of your `change`. Commit.
- The director runs the comment sweep on the target files. Send its output as a `change` of its own, before your hand edits. The `message` of a `change` is one line and cannot hold the sweep trailer, so the changed-lint check lints these files in full. When the sweep rewrites 0 files, send no `change` for it.
- Make your hand edits last, in their own commits.
- File an issue for each gap that you find in the tool: add one effect `file-issue` for each.
- Put the dogfood line in the PR body, with a link to the first hand-edit commit: add the effect `edit-pr-body` with the whole new body in a file of the run folder.

</do>

<do-not>

- Do not edit by hand before the three tool steps ran.
- Do not comment on the epic. The dogfood line in the PR body is the record.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/checks.md`
- `ai-sdlc/repository/knowledge/migration.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`
- `ai-sdlc/common-knowledge/tracker/tracking-issues.md`

</knowledge>
