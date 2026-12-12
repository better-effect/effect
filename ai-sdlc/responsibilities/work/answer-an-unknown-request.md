# Answer an unknown request

<when>

- No line of `AGENTS.md` matches the prompt.

</when>

<do>

- When the prompt is a question about the repository: answer it and change nothing.
- Otherwise say "no task matches".
- Name the two task lines of `AGENTS.md` that are nearest to the request.
- Propose a new task: a name and the list of its steps.

</do>

<do-not>

- Do not change a file, an issue or a PR.
- Do not choose a task that only looks similar.
- Do not write the new task yourself.

</do-not>

<then>

- End.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/safety.md`
- `ai-sdlc/common-knowledge/schemas/task.md`

</knowledge>
