# Request changes

<when>

- Your review has at least one critical finding. An unresolved `[decision]` finding is one.

</when>

<do>

- For each unresolved `[decision]` finding: file a model decision first, as `ai-sdlc/responsibilities/decide/file-a-model-decision.md` says, and name its issue in the finding. When the question is on the list of what models never decide, ask a person as `ai-sdlc/responsibilities/any-stage/ask-a-question.md` says.
- Post the verdict "changes requested" with the round.
- When the fix of a critical finding is a plan gap, also post the <fact>tracker.markers:plan-gap</fact> marker on the issue: the files, and why the change needs them. Swap the label to `stage:plan`. The planner routes by the markers of the issue and does not read the review of the PR, and an inline comment of a review with an empty body is easy to miss. A plan review posts no plan-gap marker: its verdict is on the issue, and the planner routes by it.
- Move the issue back to the state of its author: swap the review label to `stage:plan`, `stage:red` or `stage:green` with <action>tracker:swap-state-label</action>, and read the labels back.
- When only a new verdict of an earlier review can fix the finding, swap to the label of that review instead. Sample: the red-scope check reads no plan approval from a `MEMBER` account, so the issue goes to `stage:plan-review`, not to `stage:red`.
- Release the claim after the label swap. Do it in this order: post the verdict, swap the label, release. A verdict swaps before it releases. Only the ready marker of an author releases before its swap.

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
