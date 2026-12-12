# Take the process PR

<when>

- At least one finding is marked "fix".

</when>

<do>

- Find the one open PR that changes process files.
- When it exists: work on its branch, in your worktree. Merge the main branch into it first.
- When a worktree of an earlier pass holds that branch: work in that worktree. Make no second one.
- When none exists: use the open polish issue, or file a new one. Make its work branch from the main branch.
- Claim the polish issue for the state "polish", as for any item.

</do>

<do-not>

- Do not open a second process PR.
- Do not work in the main checkout.

</do-not>

<then>

- The claim failed: `ai-sdlc/responsibilities/polish/record-the-polish-pass.md`.
- Otherwise: go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/scope/one-process-pr-at-a-time.md`
- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/worktree.md`
- `ai-sdlc/common-knowledge/tracing/polish.md`

</knowledge>
