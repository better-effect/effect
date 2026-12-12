# Restart a dead session

<when>

- A sweep runs.
- A session failed, was interrupted, or ended without the "idle" marker.

</when>

<do>

- Free its claims. Post the "released" marker with the reason "agent dead".
- Restart it with fresh context and its brief, and nothing else.

</do>

<do-not>

- Do not restart a session that was retired as a duplicate.

</do-not>

<then>

- Next state: running.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/team-tools/sessions.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/team-tools/brief.md`

</knowledge>
