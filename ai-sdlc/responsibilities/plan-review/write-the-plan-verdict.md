# Write the plan verdict

<when>

- The checks of the plan are done.
- Or the newest marker is an approving plan verdict, and the move of its label did not land.

</when>

<do>

- When the newest marker is already an approving plan verdict, and the plan concludes `Not needed` or the verdict answers a <fact>tracker.markers:verified</fact> marker: the close did not land. Post the approving verdict again and add the effect `close-issue`, as `ai-sdlc/responsibilities/plan-review/approve-a-not-needed-plan.md` or `ai-sdlc/responsibilities/plan-review/confirm-a-verification.md` says. Do not review the plan again. Add no effect `swap-state-label`. When the label of the issue is `plan`, no row closes the issue from there: post no verdict. Add the effect `comment` with the marker <fact>tracker.markers:plan-ready</fact> for the same plan, and the effect `swap-state-label` from `plan` to `plan-review` with the row `plan-handoff`. The next plan review approves the plan and closes the issue. Skip the rest of this list, and go back to your task.
- When the newest marker is already an approving plan verdict of another plan: post no verdict and no follow-up issue. Add the effect `swap-state-label` from the label of the issue (`plan` or `plan-review`) to `red`, or to `green` when the plan lists no RED files, with the row `plan-verdict-swap-repair`. The outcome is `handed-off` with the release reason `handoff`. Skip the rest of this list, and go back to your task.
- Add one effect `comment` with the verdict marker for this review, with its round. Its first three lines are the three lines of `ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`, the `stage=plan-review` line included. The test-scope check finds the approving verdict of a plan by that line. Without it, RED gets the scope of an older verdict, and the red-files block of the plan is not read.
- A finding about the text of the plan is always a `[note]` line of the verdict, and it goes into no issue. Samples: the `base refresh:` line, the When of a criterion, a wrong count that no step writes.
- You approve: put each other finding that is not critical, and that needs a change of a repository file, into one follow-up issue with the effect `file-issue`. When there is none, file no issue. You request changes: write each such finding as a `[note]` line, and file no follow-up issue. `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md` holds the cases.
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
