# Wake the mover of a stale PR

<when>

- The watch runs.
- A PR has had no activity for longer than the limit.

</when>

<do>

- Wake its mover: the author, or a fresh reviewer.
- For a PR with a conflict: wake its author to merge the main branch.

</do>

<do-not>

- Do not merge or queue the PR yourself.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/team-tools/sessions.md`

</knowledge>
