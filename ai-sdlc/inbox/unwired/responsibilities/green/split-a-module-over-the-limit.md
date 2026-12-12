# Split a module over the limit

<when>

- A module that the plan lists would pass the line limit.

</when>

<do>

- Move code into new sibling modules.
- Keep the public exports of the module exactly the same.
- List each new file in the PR body as a move-only split.

</do>

<do-not>

- Do not change any logic in the move.

</do-not>

<then>

- Next: continue with `ai-sdlc/responsibilities/green/implement-a-change.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/scope/green-scope.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
