# Check the form of every file

<when>

- You validate the process documents.

</when>

<do>

- Open each file under `ai-sdlc/`.
- Check that it has at most <fact>limits:process-file-lines</fact>.
- Check that it has no table.
- Check that its name is in lower case with hyphens.

</do>

<do-not>

- Do not fix a file. Only report.

</do-not>

<then>

- Write each failure as one line: the file, then the rule that it breaks.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/schemas/every-file.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>
