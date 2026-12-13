# Check that every path exists

<when>

- You validate the process documents.

</when>

<do>

- Open each file under `ai-sdlc/`, and `AGENTS.md`.
- Take each text in backticks that starts with `ai-sdlc/` and ends with the Markdown file ending.
- Check that a file with that path exists.

</do>

<do-not>

- Do not fix a file. Only report.

</do-not>

<then>

- Write each failure as one line: the file, then the rule that it breaks.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/schemas/folders.md`

</knowledge>
