# Keep the flow

<when>

- The watch runs.

</when>

<do>

- Count the open issues for each priority and each state.
- Check that every review session is alive or idle.
- When a state has pickable work of the two top priorities and no running agent: wake one.

</do>

<do-not>

- Do not write code, review or merge.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/staffing/targets.md`
- `ai-sdlc/common-knowledge/team-tools/sessions.md`
- `ai-sdlc/common-knowledge/claiming/pick-order.md`

</knowledge>
