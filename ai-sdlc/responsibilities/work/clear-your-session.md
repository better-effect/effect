# Clear your session

<when>

- Your run worked an item, and the item ended: you wrote the trace note, and your slot holds no live claim.
- Your slot keeps its session from run to run.

</when>

<do>

- Delete each of your own spent self-wake tasks: <action>sessions:list-own-self-wakes</action>, then <action>sessions:delete-task</action> for each. Delete no other task.
- Schedule your next item in a cleared session with <action>sessions:self-wake</action>.
- End the turn.
- When the session tool has no such action for you, write `SELF-WAKE: no schedule_task tool` in your final message and end the turn. The next firing of your slot continues.

</do>

<do-not>

- Do not clear the session inside one item. A run that continues a claim keeps its context.
- Do not change any other scheduled task.

</do-not>

<then>

- Go back to your task. Its next step ends the run.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/context.md`
- `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`

</knowledge>

<setup>

- `ai-sdlc/setup/sessions.md`

</setup>
