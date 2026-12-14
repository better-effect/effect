# Implementation

The implementer writes the code until the frozen tests pass.

- Moves to Code review: the tests pass, the local checks pass, and the PR is marked ready.
- Moves to Test writing: the implementer disputes a frozen test.
- Moves to Plan: the change needs a file the plan does not list, or `changed-lint` reports full-rule findings in a touched file the plan does not list ("report a plan gap", "report a lint plan gap"). The PR stays open as a draft.
- Moves to Test review: GREEN carried a finished RED repair onto the PR branch ("carry a test repair", [DL-283](https://github.com/better-effect/effect/issues/1729)).
- Comes back from: code-review findings, a failed check, a conflict with `main`, an open review thread, a queue ejection, or a PR that stopped being merge-ready.
