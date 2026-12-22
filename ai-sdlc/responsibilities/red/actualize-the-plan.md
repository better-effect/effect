# Actualize the plan

<when>

- You hold the claim on an issue in the red state, and no test of it is written yet.

</when>

<do>

- When the plan has no Base line, use <action>vcs:main-sha-at</action> with the time of its plan-ready marker.
- Run <action>vcs:changed-since</action> with the Base sha of the approved plan and each file of the plan.
- No path printed: go on.
- For each path that it prints, read the file on origin/main. Compare it with the block of the file in the plan.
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

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>

<knowledge>

- `ai-sdlc/common-knowledge/planning/plan-sections.md`

</knowledge>
