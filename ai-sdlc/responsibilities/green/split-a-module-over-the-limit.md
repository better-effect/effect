# Split a module over the limit

<when>

- A module that the plan lists would pass <fact>limits:module-lines</fact>.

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

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/scope/green-scope.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
