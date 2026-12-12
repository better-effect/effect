# Write the plan verdict

<when>

- The checks of the plan are done.

</when>

<do>

- Post one verdict comment for this review, with its round.
- Put the findings that are not critical into one follow-up issue.
- When you approve: swap `stage:plan-review` to `stage:red` with <action>tracker:swap-state-label</action>, and read the labels back. The reviewer swaps the label, not the planner. Then release the claim.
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
