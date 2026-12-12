# Wake an idle session

<when>

- A session ended with the "idle" marker.
- A state that it can work has pickable work.

</when>

<do>

- Wake it with fresh context.
- Send it its brief again, and nothing else.

</do>

<do-not>

- Do not wake a session that is busy. That can leave a duplicate.
- Do not name an item in the wake message. The agent picks its own work.

</do-not>

<then>

- Next state: running.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/team-tools/sessions.md`
- `ai-sdlc/common-knowledge/claiming/pick-order.md`
- `ai-sdlc/common-knowledge/team-tools/brief.md`

</knowledge>
