# Route: in red, by the kind of plan

<switch>

- When the plan is a test repair: read `ai-sdlc/responsibilities/red/repair-a-test.md`.
- When the plan is a cleanup repair: read `ai-sdlc/responsibilities/red/clean-up-tests.md`.
- When the plan lists no RED files: the plan review missed its I09 swap. Write no tests and open no PR. Add the effect `swap-state-label` from `red` to `green`, with the row `red-no-red-files-repair`. The outcome is `handed-off` with the release reason `handoff`, and go back to your task.
- Otherwise: read `ai-sdlc/responsibilities/red/write-failing-tests.md`.

</switch>
