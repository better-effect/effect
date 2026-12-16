# Name the mover of a PR

<when>

- A sweep runs.
- A PR is open.

</when>

<do>

- Name what the PR waits on: a fix by the author, a verdict, a check, a conflict, or a decision by a person.
- Name the mover: the stage of its issue, never a worker.
- Write the PR, what it waits on and its mover in the sweep note.
- When no eligible session works in that stage, report the shortage as the staffing changes file says.
- When a review waits and no reviewer of a better level can take it, post a grant for one reviewer that is no contributor. A grant permits. It directs nobody. The named worker picks the PR by the pick order.

</do>

<do-not>

- Do not give the PR to a worker. Do not wake a session or send it a message.
- Do not review or merge the PR yourself.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/staffing/observer-reports.md`
- `ai-sdlc/common-knowledge/staffing/targets.md`
- `ai-sdlc/common-knowledge/staffing/staffing-changes.md`
- `ai-sdlc/common-knowledge/review/reviewer-fallback.md`

</knowledge>
