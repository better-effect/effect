# Route: in plan, by the kind of issue

<switch>

- When the plan concludes that the issue is not needed: read `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.
- When the issue only reruns a stated check: read `ai-sdlc/responsibilities/plan/verify-without-a-change.md`.
- When a merged PR already meets every criterion: read `ai-sdlc/responsibilities/plan/verify-without-a-change.md`.
- When the issue records a choice and asks for no change (sample: a rule that stays off, with `Revisit when: never`), or asks only for an edit of the text of another issue or PR: conclude `Not needed`, and write the corrected text in the body. Read `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.
- When the issue only tracks open child issues: write no plan. The outcome is `blocked`, with one effect `add-dependency` for each open child, and go back to your task.
- When the approved plan of another open issue holds the whole change: write no plan. The outcome is `blocked`, with the effect `add-dependency` for that issue, and go back to your task.
- When an open PR given to the issue (an adopted PR) already holds the change: plan its files and its tests as for a new change. RED pushes the tests to its branch, and GREEN adds no commit when the PR already does what the plan says. Write in the plan that RED starts again, or that no earlier `RED-SHA` carries: `ai-sdlc/routes/in-red.md` routes an approved plan by that sentence, and without it RED stops for a decision. Read `ai-sdlc/responsibilities/plan/write-a-plan.md`.
- Otherwise: read `ai-sdlc/responsibilities/plan/write-a-plan.md`.

</switch>
