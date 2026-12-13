# Check every task

<when>

- You validate the process documents.

</when>

<do>

- Open each file in `ai-sdlc/tasks/`.
- Check that the title starts with "Task:".
- Check that the file is one numbered list.
- Check that each step is one path, or one plain sentence about the order.
- Check that no step holds a condition about the item.

</do>

<do-not>

- Do not fix a file. Only report.

</do-not>

<then>

- Write each failure as one line: the file, then the rule that it breaks.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/schemas/task.md`

</knowledge>
