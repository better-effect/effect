# Retire a duplicate session

<when>

- A sweep runs.
- Two live sessions have one id.

</when>

<do>

- Keep the session that the sweep started. Otherwise keep the older one.
- Tell the other session to finish its pass, release its claims and stop.
- Log the "duplicate retired" marker.

</do>

<do-not>

- Do not restart a retired session. A replacement gets the next free slot.

</do-not>

<then>

- Next state: one session for each id. Do this before every other session check.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/team-tools/session-names.md`

</knowledge>
