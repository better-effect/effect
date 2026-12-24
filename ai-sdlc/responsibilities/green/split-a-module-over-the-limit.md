# Split a module over the limit

<when>

- The planned code pushes a module that the plan lists past <fact>limits:module-lines</fact>. Count the lines of the module on the main branch first. A module that is over the limit on main already is not split in GREEN: its split is the work of its own issue.

</when>

<do>

- Move code into new sibling modules.
- Keep the public exports of the module exactly the same.
- List each new file in the PR body as a move-only split: add the effect `edit-pr-body` with the whole new body in a file of the run folder.

</do>

<do-not>

- Do not change any logic in the move.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
