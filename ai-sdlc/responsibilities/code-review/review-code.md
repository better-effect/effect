# Review code

<when>

- You hold the claim on an issue in code review.
- The PR is ready. Every check on its head has finished, apart from the verdict status.

</when>

<do>

- First look at the state of the PR. A conflict or a failed check ends the review.
- Work in the worktree of your work order. Note the head commit of the PR that the order names. The verdict is for that commit only. Do not check out the local branch `issue-<n>`.
- Read `inputs/body-history.json`. When the body of the issue changed after the approving plan verdict, review against the approved text. A change of a criterion after the approval has no approval: report it as a critical finding that only a new plan review can fix, and `ai-sdlc/responsibilities/any-stage/request-changes.md` moves the item to plan review with the row `review-to-earlier-review`.
- Do these checks in order: the mechanics, the test integrity, the standards, the steps of this repository.
- Do the security, the performance and the bug review.
- Do not do these checks from memory. Each file names the next one in its `then` block: follow that chain file by file, from the route below to `ai-sdlc/responsibilities/code-review/review-bugs.md` and the verdict.

- For a batch, read every member and check its acceptance criteria against the exact head. In the approved verdict include a separate line `BATCH VERIFIED #<n> | evidence` for each fully verified member. Replace the example number and proof. Leave out uncovered members. A batch PR closes only the batch issue. The runner releases uncovered work after merge.

</do>

<do-not>

- Do not push to the branch.
- Do not review code that you may not review. The runner checks it again on a new read of the item before the verdict goes out.
- Do not fix the code yourself.

</do-not>

<then>

- Next: `ai-sdlc/routes/in-code-review-by-kind-of-pr.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews.md`
- `ai-sdlc/repository/knowledge/review.md`
- `ai-sdlc/common-knowledge/review/reviewer-fallback.md`
- `ai-sdlc/common-knowledge/claiming/what-you-may-work.md`
- `ai-sdlc/common-knowledge/commands/pr-state.md`
- `ai-sdlc/common-knowledge/claiming/pickable.md`
- `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`

</knowledge>
