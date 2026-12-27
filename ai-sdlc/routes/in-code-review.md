# Route: in code review, by the condition of the PR

The runner takes this route from data. A session reads it only when its order names it. When the newest verdict asks for changes on the current head, the runner does the row `code-changes-swap-repair` and starts no session.

<switch>

- When the PR conflicts with the main branch: read `ai-sdlc/responsibilities/code-review/return-a-pr-with-a-conflict.md`.
- When a check on the PR failed: read `ai-sdlc/responsibilities/code-review/return-a-pr-with-a-failed-check.md`.
- When a check on the PR still runs: go back to your task.
- When the newest verdict is a `VERDICT: APPROVED` for the current head and its verdict status is success: read `ai-sdlc/responsibilities/code-review/approve-code.md`.
- Otherwise: read `ai-sdlc/responsibilities/code-review/review-code.md`.

</switch>
