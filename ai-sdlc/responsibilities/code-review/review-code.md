# Review code

<when>

- You hold the claim on an issue in code review.
- The PR is ready. Every check on its head has finished, apart from the verdict status.

</when>

<do>

- First look at the state of the PR. A conflict or a failed check ends the review.
- Check out the head of the PR in a worktree. Note the commit. The verdict is for that commit only. Make the worktree detached at the remote branch of the PR with <action>vcs:add-worktree-detached</action>. Do not check out the local branch `issue-<n>`: a run of GREEN can hold it, and its local commits are not the PR head (#677, 14 Dec).
- Do these checks in order: the mechanics, the test integrity, the standards, the migration, the clean room.
- Do the security, the performance and the bug review.
- Do not do these checks from memory. Each file names the next one in its `then` block: follow that chain file by file, from the route below to `ai-sdlc/responsibilities/code-review/review-bugs.md` and the verdict. A review that read only the route and did the security, performance and bug review inline missed their files (#833, 13 Dec).

</do>

<do-not>

- Do not push to the branch.
- Do not review code that you may not review. Check it again on a new read of the item before you post the verdict.
- Do not fix the code yourself.

</do-not>

<then>

- Next: `ai-sdlc/routes/in-code-review-by-kind-of-pr.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews.md`
- `ai-sdlc/common-knowledge/review/code-review-rules.md`
- `ai-sdlc/common-knowledge/review/reviewer-fallback.md`
- `ai-sdlc/common-knowledge/claiming/what-you-may-work.md`
- `ai-sdlc/common-knowledge/commands/pr-state.md`
- `ai-sdlc/common-knowledge/claiming/pickable.md`
- `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`

</knowledge>
