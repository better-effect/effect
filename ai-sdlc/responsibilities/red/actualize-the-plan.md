# Actualize the plan

<when>

- You hold the claim on an issue in the red state, and no test of it is written yet.

</when>

<do>

- Read `inputs/plan-changes.md` of the run folder. The runner compared the files of the plan with `origin/main` from the `Base:` line of the plan before your order. The file names the new sha.
- When the file says that no file changed: go on.
- For each path that it lists, read the file in your worktree, or in a scratch worktree at `origin/main` when the branch does not hold the change. Compare it with the block of the file in the plan.
- When the file says that it did not compare, do the same for each file of the plan.
- When each block still holds, add the effect `comment` with no marker: "Plan actualized: Base <new sha>", then one line per changed path with what changed.
- When a block no longer holds, because a criterion, the file list or a public type must change: report a plan gap.

</do>

<do-not>

- Do not write tests from a block that no longer holds.

</do-not>

<then>

- Next: `ai-sdlc/routes/in-red-by-kind-of-plan.md`.
- After a plan gap: `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/planning/plan-sections.md`

</knowledge>
