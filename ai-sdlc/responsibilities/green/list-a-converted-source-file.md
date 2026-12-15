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

- `ai-sdlc/specific-knowledge/commands/changed-lint.md`
- `ai-sdlc/specific-knowledge/migration/proof-of-no-finding.md`

</knowledge>
