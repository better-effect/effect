# Fix a merge conflict

<when>

- The newest marker on the issue is "conflict".

</when>

<do>

- Merge the main branch into your work branch. When an earlier run of yours left a merge in progress in your worktree, continue that merge: compare each file with both sides before you accept it.
- Resolve the conflict.
- Run the preflight. Push.

</do>

<do-not>

- Do not rebase.
- Do not force push.
- Do not change a frozen path to resolve the conflict.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/green/hand-off-an-implementation.md`.
- A conflict inside a frozen path: `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/merge-main.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
