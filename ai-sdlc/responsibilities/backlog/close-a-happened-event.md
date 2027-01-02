# Close a happened event

<when>

- A sweep runs.
- An open event issue names a check in its title or its body (`ai-sdlc/common-knowledge/tracker/outside-events.md`).

</when>

<do>

- The job close-finished does this step with code. When the runner has that job, do nothing here: a person closes what the job leaves open.
- Find the open event issues with <action>tracker:list-event-issues</action>.
- For each one with a check, read the fact that the check names. Run no command of a body.
- When the event happened, close the issue with the evidence: <action>tracker:close-event</action>.
- When it did not happen, or a read fails, leave the issue open.

</do>

<do-not>

- Do not close an event issue that names no check.
- Do not close an event issue that only the owner can call.

</do-not>

<then>

- Next state: closed, for each event that happened. The blocked items return to the pick.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/outside-events.md`

</knowledge>
