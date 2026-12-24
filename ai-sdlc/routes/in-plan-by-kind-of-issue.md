# Route: in plan, by the kind of issue

<switch>

- When the body already holds a complete plan, with each section filled and no template placeholder, and no "plan ready" marker stands for it: an earlier run saved the plan and ended before its hand-off. Write no second plan. A draft that the author of the issue wrote is no complete plan: take the line below that fits. Check the plan against the code on the newest main and correct what is wrong, as the section "A later run of the same item" of `ai-sdlc/common-knowledge/claiming/runs-and-slots.md` says. Then read `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.
- When the plan concludes that the issue is not needed: read `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.
- When the issue only reruns a stated check: read `ai-sdlc/responsibilities/plan/verify-without-a-change.md`.
- When a merged PR already meets every criterion: read `ai-sdlc/responsibilities/plan/verify-without-a-change.md`.
- When an open PR given to the issue (an adopted PR) already holds the change: plan its files and its tests as for a new change. RED pushes the tests to its branch, and GREEN adds no commit when the PR already does what the plan says. Write in the plan that RED starts again, or that no earlier `RED-SHA` carries: `ai-sdlc/routes/in-red.md` routes an approved plan by that sentence, and without it RED stops for a decision. Read `ai-sdlc/responsibilities/plan/write-a-plan.md`.
- Otherwise: read `ai-sdlc/responsibilities/plan/write-a-plan.md`.

</switch>
