# Lend idle agents to planning

<when>

- A sweep runs. Every open PR has a mover.
- Plan or plan review is the bottleneck.

</when>

<do>

- When plan has more pickable issues than planners: wake idle sessions that write tests or implement, as extra planners.
- Tell them to check their own state first on every pass.

</do>

<do-not>

- Do not wake a code reviewer for plan review.
- Do not let an agent review work of its own vendor.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/team-tools/sessions.md`
- `ai-sdlc/common-knowledge/review/reviewer-fallback.md`

</knowledge>
