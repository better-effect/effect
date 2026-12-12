# Push the polish

<when>

- You committed at least one fix.

</when>

<do>

- Run the process check once more. It must find no problem.
- Push the branch.
- When no PR exists: open it. Its body starts with "Closes" and the number of the polish issue.
- Add one section to the PR body for this pass: each finding, its change and the links of its trace notes.
- Ask a person to review and merge the PR. The merge is the approval of the change.

</do>

<do-not>

- Do not merge the PR, queue it or approve it.
- Do not push without the hooks.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracing/polish.md`
- `ai-sdlc/common-knowledge/commands/process-docs-check.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
