# Check the size of a plan

<when>

- The file list of the plan is complete.

</when>

<do>

- Estimate the added lines. Deleted lines are free. Do not count lines of test spec files.
- Count formatter-only re-indentation without whitespace. Plan it as its own commit.
- Do not count a commit that only renames names.
- When you have the planned edits as a patch, count the added lines of the patch. Do not estimate.
- Over the hard limit, split the issue. Do not ask for an exception.

- Write `Planned added lines: 120` on a line of its own in the How section. Replace 120 with the total counted by the PR size gate. Exclude files ending in `.spec.ts` and files marked as generated. For a batch, read every member and keep a separate acceptance criterion for each one.

</do>

<then>

- Over the limit, or more than one concern: `ai-sdlc/responsibilities/plan/split-a-large-issue.md`.
- Otherwise: `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/scope/one-issue-one-branch-one-pull-request.md`
- `ai-sdlc/common-knowledge/commands/commit-messages.md`

</knowledge>
