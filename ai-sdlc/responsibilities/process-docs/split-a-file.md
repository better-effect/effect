# Split a file

<when>

- A file covers more than one concern, or passes <fact>limits:process-file-lines</fact>.

</when>

<do>

- Name each concern.
- Write one file for each concern.
- Point every file that named the old file to the right new file.
- Delete the old file.

</do>

<do-not>

- Do not change a rule in the split.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/process-docs/check-the-links.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/schemas/every-file.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>
