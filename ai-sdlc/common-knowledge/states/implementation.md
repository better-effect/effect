# Implementation

The implementer writes the code until the frozen tests pass.

- Moves to Code review: the tests pass, the local checks pass, and the PR is marked ready.
- Moves to Test writing: the implementer disputes a frozen test.
- Moves to Plan: the change needs a file the plan does not list, or `changed-lint` reports full-rule findings in a touched file the plan does not list (`ai-sdlc/responsibilities/green/report-a-plan-gap.md`, `ai-sdlc/responsibilities/any-stage/report-a-lint-plan-gap.md`). The PR stays open as a draft.
- Moves to Test review: GREEN carried a finished RED repair onto the PR branch (`ai-sdlc/responsibilities/green/carry-a-test-repair.md`, [DL-283](https://github.com/better-effect/effect/issues/1729)).
- Comes back from: code-review findings, a failed check, a conflict with `main`, an open review thread, a queue ejection, or a PR that stopped being merge-ready.
