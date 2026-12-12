# Review code

<when>

- You hold the claim on an issue in code review.
- The PR is ready. Every check on its head has finished, apart from the verdict status.

</when>

<do>

- First look at the state of the PR. A conflict or a failed check ends the review.
- Check out the head of the PR in a worktree. Note the commit. The verdict is for that commit only.
- Do these checks in order: the mechanics, the test integrity, the standards, the migration, the clean room.
- Do the security, the performance and the bug review.

</do>

<do-not>

- Do not push to the branch.
- Do not review code from a model of your own vendor, except under the reviewer fallback.
- Do not fix the code yourself.

</do-not>

<then>

- Next: `ai-sdlc/routes/in-code-review-by-kind-of-pr.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews.md`
- `ai-sdlc/common-knowledge/review/code-review-rules.md`
- `ai-sdlc/common-knowledge/review/reviewer-fallback.md`
- `ai-sdlc/common-knowledge/commands/pr-state.md`
- `ai-sdlc/common-knowledge/claiming/pickable.md`

</knowledge>
