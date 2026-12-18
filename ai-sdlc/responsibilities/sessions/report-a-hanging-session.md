# Report a hanging session

<when>

- A sweep runs.
- A session shows as running.
- Its claim has a lease in the past. Or it holds no claim and wrote nothing for <fact>limits:silence</fact>.

</when>

<do>

- Name the machine, the slot and the time of its last beat in the sweep note. The start lines of the runners on the sweep log name the machine of each slot.

</do>

<do-not>

- Do not start, wake, message or stop a session. The runner of each machine starts its workers and stops their stuck runs.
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
