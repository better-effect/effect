# Route: in green, by the kind of plan

<switch>

- When a finished test repair cannot be pushed, only because of conflicts in implementation files: read `ai-sdlc/responsibilities/green/carry-a-test-repair.md`.
- When the plan is a test repair without implementation files: read `ai-sdlc/responsibilities/green/finish-a-test-repair.md`.
- When the plan lists no RED file and no GREEN file, and a merged PR already meets every criterion: read `ai-sdlc/responsibilities/plan/verify-without-a-change.md`.
- When the work branch already holds the whole change of the plan: read `ai-sdlc/tasks/check-a-change-in-green.md`.
- When the plan says "rename repair", do the rename and its proof as the rename repair file says; the proof in the PR body takes the place of the frozen-tests line, and a run on #864 had no line for it (14 Dec): read `ai-sdlc/responsibilities/green/implement-a-change.md`.
- Otherwise: read `ai-sdlc/responsibilities/green/implement-a-change.md`.

</switch>
