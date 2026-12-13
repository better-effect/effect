# Check that no flow has a cycle

<when>

- You validate the process documents.

</when>

<do>

- Start at `AGENTS.md`.
- Follow each flow link: a step of a task, a line of a switch, a line of a "then" section.
- Keep the list of the files on your way.
- A file that is already on your way is a cycle. Report the way.

</do>

<do-not>

- Do not fix a file. Only report.

</do-not>

<then>

- Write each failure as one line: the files of the cycle, in order.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/schemas/flows.md`

</knowledge>
