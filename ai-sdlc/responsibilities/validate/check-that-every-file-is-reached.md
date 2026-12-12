# Check that every file is reached

<when>

- You validate the process documents.

</when>

<do>

- Start a list with `AGENTS.md`.
- Add each file that a file on the list names. Repeat until the list does not grow.
- Check that each file in `ai-sdlc/tasks/`, `ai-sdlc/routes/`, `ai-sdlc/responsibilities/` and `ai-sdlc/common-knowledge/` is on the list.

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
