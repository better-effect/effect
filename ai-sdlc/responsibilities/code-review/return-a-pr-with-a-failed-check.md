# Return a PR with a failed check

<when>

- A check on the PR failed. The PR has no conflict.
- The check is not `Verdict`, `review/verdict` or a `CI` that fails only with them. `Verdict` fails until your review approves the head. Go on with the review in that case: `ai-sdlc/responsibilities/code-review/review-code.md`.

</when>

<do>

- Add the effect `comment` with the marker <fact>tracker.markers:failed-check</fact> and the name of the check, as the checks input file gives it. Under it, put one line each: the link of the failed run, the head commit of the PR, and the failing file with its test case (for example `TPIN-01`) from the failed log (the request `failed-log` with the run, and the outcome `needs-input`).
- When the failing file is not in the PR, look for an open issue that tracks the failure with the request `search`, with the test case or the file name as the words. When one is open, add the line `cause outside the PR: #<issue>`. GREEN then adds the effect `add-dependency` with that issue as the blocker, ends with the outcome `blocked` and does not search again (`ai-sdlc/common-knowledge/gates/a-check-fails-only-in-ci.md`).
- Add the effect `swap-state-label` from `code-review` to `green`, with the row `code-failed-check`.
- The outcome is `handed-off` with the release reason `handoff`: GREEN has the next step.

</do>

<then>

- Next state: green.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/merge-ready.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
