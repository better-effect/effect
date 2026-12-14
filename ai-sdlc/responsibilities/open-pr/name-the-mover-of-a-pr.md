# Name the mover of a PR

<when>

- A sweep runs.
- A PR is open.

</when>

<do>

- Name what the PR waits on: a fix by the author, a verdict, a check, a conflict, or a decision by a person.
- Name the mover: the responsibility of the state of its issue.
- When the mover is idle, wake it. Tell it which PR to take.
- When no session can hold that responsibility, name the shortage in the sweep note. Start no session.
- When a review waits and no reviewer of a better level can take it, post a grant for one reviewer that is no contributor.

</do>

<do-not>

- Do not review or merge the PR yourself.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/team-tools/sessions.md`
- `ai-sdlc/common-knowledge/staffing/targets.md`
- `ai-sdlc/common-knowledge/staffing/staffing-changes.md`
- `ai-sdlc/common-knowledge/review/reviewer-fallback.md`

</knowledge>
