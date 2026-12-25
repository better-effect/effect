# Write the plan verdict

<when>

- The checks of the plan are done.
- Or the newest marker is an approving plan verdict, and the move of its label did not land.

</when>

<do>

- When the newest marker is already an approving plan verdict: post no verdict and no follow-up issue. Add the effect `swap-state-label` from the label of the issue (`plan` or `plan-review`) to `red`, or to `green` when the plan lists no RED files, with the row `plan-verdict-swap-repair`. The outcome is `handed-off` with the release reason `handoff`. Skip the rest of this list, and go back to your task.
- Add one effect `comment` with the verdict marker for this review, with its round. Its first three lines are the three lines of `ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`, the `stage=plan-review` line included. The test-scope check finds the approving verdict of a plan by that line. Without it, RED gets the scope of an older verdict, and the red-files block of the plan is not read.
- Put the findings that are not critical into one follow-up issue: add the effect `file-issue`. When each finding is critical, add no effect `file-issue`, and say so in the verdict.
- When you approve a plan that lists no RED files: add the effect `swap-state-label` from `plan-review` to `green`, with the row `plan-approve-no-red`, not to `red`. GREEN opens the PR without tests.
- When you approve a plan that lists RED files: add the effect `swap-state-label` from `plan-review` to `red`, with the row `plan-approve`. Add no second verdict. The reviewer swaps the label, not the planner. The outcome is `handed-off` with the release reason `handoff`.
- When you do not approve: add no effect `swap-state-label` here. The next route adds it and ends the run.

</do>

<do-not>

- Do not block the approval for a finding that is not critical.

</do-not>

<then>

- Next: `ai-sdlc/routes/after-a-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`
- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/review/acceptance-criterion-rewording.md`

</knowledge>
