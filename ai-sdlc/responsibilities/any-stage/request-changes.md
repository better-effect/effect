# Request changes

<when>

- Your review has at least one critical finding. An unresolved `[decision]` finding is one.

</when>

<do>

- For each unresolved `[decision]` finding: file a model decision first, as `ai-sdlc/responsibilities/decide/file-a-model-decision.md` says, and name its issue in the finding. When the question is on the list of what models never decide, ask a person as `ai-sdlc/responsibilities/any-stage/ask-a-question.md` says.
- Post the verdict "changes requested" with the round.
- Move the issue back to the state of its author: swap the review label to `stage:plan`, `stage:red` or `stage:green` with <action>tracker:swap-state-label</action>, and read the labels back.
- When only a new verdict of an earlier review can fix the finding, swap to the label of that review instead. Sample: the red-scope check reads no plan approval from a `MEMBER` account, so the issue goes to `stage:plan-review`, not to `stage:red`.
- Release the claim.

</do>

<then>

- Next state: plan, red or green: the state of the author. Or the earlier review whose new verdict fixes the finding.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
