# List a converted source file

<when>

- A dogfood child converts a source file.

</when>

<do>

- Add the path of the file to the changed-lint list.
- Run the changed-lint check. It must report no findings.

</do>

<then>

- Next: continue with `ai-sdlc/responsibilities/green/implement-a-change.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/changed-lint.md`
- `ai-sdlc/common-knowledge/migration/proof-of-no-finding.md`

</knowledge>
