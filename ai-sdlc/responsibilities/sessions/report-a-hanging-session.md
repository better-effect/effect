# Report a hanging session

<when>

- A sweep runs.
- A session shows as running.
- Its claim has a lease in the past. Or it holds no claim and wrote nothing for <fact>limits:silence</fact>.

</when>

<do>

- Name the session, its slot and the time of its last beat in the sweep note.

</do>

<do-not>

- Do not start, wake, message or stop a session. The scheduler starts the workers. Only `ai-sdlc/responsibilities/sessions/stop-a-stuck-run.md` stops a run.
- Do not free the claim. A worker takes it over.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/staffing/observer-reports.md`
- `ai-sdlc/common-knowledge/team-tools/slots.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>
