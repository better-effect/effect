# Keep the staffing targets

<when>

- A sweep runs.

</when>

<do>

- Start a session when its state has pickable work and fewer sessions than the target run.
- Keep two vendors in each pair of author and reviewer.
- When no reviewer of another vendor is free: use the reviewer fallback. Say so in the sweep note.
- When a state stays over its backlog limit: recommend one more session in the sweep note.

</do>

<do-not>

- Do not leave a review state waiting.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/staffing/targets.md`
- `ai-sdlc/common-knowledge/staffing/general.md`
- `ai-sdlc/common-knowledge/team-tools/session-names.md`
- `ai-sdlc/common-knowledge/review/reviewer-fallback.md`

</knowledge>
