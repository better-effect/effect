# Check every route

<when>

- You validate the process documents.

</when>

<do>

- Open each file in `ai-sdlc/routes/`.
- Check that the title starts with "Route:".
- Check that each line starts with "When" or "Otherwise".
- Check that each line ends with one path to read, or with "go back to your task".
- Check that the last line starts with "Otherwise".
- Check that only the last line starts with "Otherwise".
- Run the inventory test of the transition table: each route line maps to a row or to a line that moves no stage, and each entry of a row names a route line that exists.

</do>

<do-not>

- Do not fix a file. Only report.

</do-not>

<then>

- Write each failure as one line: the file, then the rule that it breaks.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/schemas/route.md`
- `ai-sdlc/common-knowledge/states/transition-table.md`

</knowledge>
