# Approve a "not needed" plan

<when>

- The plan concludes that the issue is not needed.

</when>

<do>

- Check that the plan states the reason and the decision that it rests on.
- Read that decision.
- When you agree: add the effect `comment` with the approved verdict marker <fact>tracker.markers:verdict-approved</fact>. Then add the effect `close-issue` with the reason `not planned` and the comment `Not needed: {{url:<place>}}`, where the place is the place of the verdict `comment` in the list of effects. Add no effect `swap-state-label`: the close ends the item (row `not-needed-approve`). No PR opens. The outcome is `completed` with the release reason `done`. A sweep closes the issue only when the reviewer did not.
- When you disagree: request changes.

</do>

<then>

- Next: `ai-sdlc/routes/after-a-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
