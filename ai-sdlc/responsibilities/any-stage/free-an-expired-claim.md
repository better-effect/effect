# Free an expired claim

<when>

- A sweep runs.
- A claim has no agent any more: its lease is past.
- No "released" marker names that claim yet.

</when>

<do>

- Delete the claim.
- Post the "released" marker with the reason "lease expired".

</do>

<do-not>

- Do not touch a live claim of another agent.

</do-not>

<then>

- The same issue and state had an expired claim before: `ai-sdlc/responsibilities/any-stage/escalate-a-repeated-expired-claim.md`.
- A claim that is the first tests branch: `ai-sdlc/responsibilities/any-stage/end-a-stale-first-tests-claim.md`.
- Otherwise next state: the same.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/branches.md`
- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/claiming/claiming.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
