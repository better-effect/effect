# Route: in red, by the kind of plan

<switch>

- When the plan is a test repair: read `ai-sdlc/responsibilities/red/repair-a-test.md`.
- When the plan is a cleanup repair: read `ai-sdlc/responsibilities/red/clean-up-tests.md`.
- When the plan lists no RED files: the plan review missed its I09 swap. Write no tests and open no PR. Swap `stage:red` to `stage:green` with <action>tracker:swap-state-label</action>, read the labels back, release the claim with the reason `handoff`, and go back to your task.
- Otherwise: read `ai-sdlc/responsibilities/red/write-failing-tests.md`.

</switch>
