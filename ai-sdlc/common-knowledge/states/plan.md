# Plan

The planner writes the plan in the issue body.

- Moves to Plan review: the plan is ready, or a verify-only or delivered issue has a `VERIFIED` comment (`ai-sdlc/responsibilities/plan/verify-without-a-change.md`, `ai-sdlc/responsibilities/plan-review/confirm-a-verification.md`; [DL-277](https://github.com/better-effect/effect/issues/1700), [DL-328](https://github.com/better-effect/effect/issues/2104)). The reviewer from another vendor reruns the check, and the issue closes without a PR.
- Moves on to Test writing or Implementation: a `PLAN GAP (DL-276)` for files that `changed-lint` found. The planner adds the files without a new plan round (`ai-sdlc/responsibilities/plan/add-files-for-a-plan-gap.md`).
- Stays in Plan: the issue is too large or has more than one concern. The planner keeps the first part and files the rest to the backlog.
- Comes back from: plan-review findings, a plan gap reported by the implementer or the code reviewer, a changed spec, or a PR that had no issue.
- A PR in this state (an adopted PR, or one paused by a plan gap) with a failed check or a conflict: the planner fixes it.
