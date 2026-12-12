# Restart a silent session

<when>

- A sweep runs.
- A session runs, does not wait, and has shown no activity for longer than the silence limit.

</when>

<do>

- Interrupt it.
- Restart it with fresh context and its brief.
- Free its expired claims.

</do>

<then>

- Next state: running.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/team-tools/sessions.md`

</knowledge>
