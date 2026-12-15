# Write the plan verdict

<when>

- The checks of the plan are done.

</when>

<do>

- Post one verdict comment for this review, with its round. Its first three lines are the three lines of `ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`, the `stage=plan-review` line included. The test-scope check finds the approving verdict of a plan by that line. Without it, RED gets the scope of an older verdict, and the red-files block of the plan is not read.
- Each finding cites the rule that it breaks by a path that `origin/main` holds, and by the name of its section when the file has sections. Read each cited path on `origin/main` before you post. A cite of a path that does not exist sends the planner on a search.
- Put the findings that are not critical into one follow-up issue.
- When you approve a plan that lists no RED files: swap `stage:plan-review` to `stage:green` (I09), not to `stage:red`. GREEN opens the PR without tests.
- When you approve: swap `stage:plan-review` to `stage:red` with <action>tracker:swap-state-label</action>, and read the labels back. After a missed swap, the old label can be `stage:plan`: swap the stage label that is there. Post no second verdict. The reviewer swaps the label, not the planner. Then release the claim.
- When you do not approve: keep the claim. The next route moves the label and releases it.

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
