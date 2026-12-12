# Request changes

<when>

- Your review has at least one critical finding.
- No finding needs a decision.

</when>

<do>

- Post the verdict "changes requested" with the round.
- Move the issue back to the state of its author: swap the review label to `stage:plan`, `stage:red` or `stage:green` with <action>tracker:swap-state-label</action>, and read the labels back.
- Release the claim.

</do>

<then>

- Next state: plan, red or green: the state of the author.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
