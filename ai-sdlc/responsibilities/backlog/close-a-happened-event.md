# Close a happened event

<when>

- A sweep runs.
- An open event issue has a check command in its body (`ai-sdlc/common-knowledge/tracker/outside-events.md`).

</when>

<do>

- Find the open event issues with <action>tracker:list-event-issues</action>.
- For each one with a check command, ask the director to run the command once, and read its report.
- When the result is the result that the body names as "happened", close the issue with the output: <action>tracker:close-event</action>.
- When the result is another one, or the command fails, leave the issue open.

</do>

<do-not>

- Do not close an event issue that has no check command.
- Do not close an event issue that only the owner can call.
- Ask for no command that changes anything outside a worktree.

</do-not>

<then>

- Next state: closed, for each event that happened. The blocked items return to the pick.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/outside-events.md`

</knowledge>
