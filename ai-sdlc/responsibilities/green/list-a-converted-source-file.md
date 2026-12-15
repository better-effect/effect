# List a converted source file

<when>

- A dogfood child converts a source file.

</when>

<do>

- Add the path of the file to the changed-lint list.
- Run the changed-lint check. It must report no findings.

</do>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/commands/changed-lint.md`
- `ai-sdlc/repository/knowledge/migration/proof-of-no-finding.md`

</knowledge>
