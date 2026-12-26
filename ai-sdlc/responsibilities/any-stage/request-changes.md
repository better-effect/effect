# Request changes

<when>

- Your review has at least one critical finding. An unresolved `[decision]` finding is one.

</when>

<do>

- For each unresolved `[decision]` finding: add the effect `file-issue` for a model decision first, as `ai-sdlc/responsibilities/decide/file-a-model-decision.md` says, and name its issue in the finding. When the question is on the list of what models never decide, ask a person as `ai-sdlc/responsibilities/any-stage/ask-a-question.md` says.
- Add the effect `comment` with the marker <fact>tracker.markers:verdict-changes-requested</fact> ("changes requested") and the round.
- When the fix of a critical finding is a plan gap, also add the effect `comment` on the issue with the marker <fact>tracker.markers:plan-gap</fact>: the files, and why the change needs them. Add the effect `swap-state-label` to `stage:plan`, with the row `review-plan-gap`: it is the one swap of the result, so the next step adds none. The planner routes by the markers of the issue and does not read the review of the PR, and an inline comment of a review with an empty body is easy to miss. A plan review posts no plan-gap marker: its verdict is on the issue, and the planner routes by it.
- A bug whose fix stays in files that the plan lists is no plan gap: move the issue back to the state that may change that file.
- Otherwise move the issue back to the state of its author: add the effect `swap-state-label` from the review label to `stage:plan`, `stage:red` or `stage:green`, with the row `plan-changes`, `tests-changes` or `code-changes`.
- When only a new verdict of an earlier review can fix the finding, add the effect `swap-state-label` to the label of that review instead, with the row `review-to-earlier-review`. Sample: the red-scope check reads no plan approval from a `MEMBER` account, so the issue goes to `stage:plan-review`, not to `stage:red`.
- The outcome is `handed-off` with the release reason `handoff`.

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
