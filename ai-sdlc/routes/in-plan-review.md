# Route: in plan review, by the newest marker

The runner takes this route from data. A session reads it only when its order names it.

Route by the newest marker that is not a claim, released or trace marker: `ai-sdlc/common-knowledge/tracker/markers.md`.

Before your order the runner made a scratch worktree at `origin/main`, and ran the plan-base check and the changed-lint check in it. `inputs/measurements.md` names the worktree and the status of each check. Ask for a scratch worktree with the request `scratch-worktree` only when that file says that none was made.

<switch>

- When it is "verified": read `ai-sdlc/responsibilities/plan-review/confirm-a-verification.md`.
- When the newest marker is an approved verdict: complete the label transition with `ai-sdlc/responsibilities/plan-review/write-the-plan-verdict.md`.
- Otherwise: read `ai-sdlc/routes/in-plan-review-by-conclusion.md`.

</switch>
