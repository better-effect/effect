# Return a PR with a failed check

<when>

- A check on the PR failed. The PR has no conflict.
- The check is not `Verdict`, `review/verdict` or a `CI` that fails only with them. `Verdict` fails until your review approves the head. Go on with the review in that case: `ai-sdlc/responsibilities/code-review/review-code.md`.
- The runner returns such a PR itself, with no session. You get this step only when it could not: a log that it cannot read, or a cause that needs judgement.

</when>

<do>

- Read the log of each failed check in `inputs/failed-logs/`. When a log is missing, ask for it with the request `failed-log` and the outcome `needs-input`. The `run` is the field `runId` of the check in `inputs/pr-checks.json`.
- Add one effect `comment` on the issue, not on the PR, with the marker <fact>tracker.markers:failed-check</fact> and the name of the check, as the checks input file gives it. Add only one comment, also when several checks failed: the first line names a check whose cause you know. Under it, put one line each:
  - the link of the failed run;
  - the head commit of the PR;
  - the failing file with its test case, for example `TPIN-01`. For a lint, a format or a docs check, give the rule id or the name of the task in place of the test case. When the log names no file, write `file: not in the log` and the failed task. Do not guess the file from the source;
  - each other failed check, with its file and its cause.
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
