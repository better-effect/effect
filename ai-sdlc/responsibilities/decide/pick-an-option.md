# Pick an option

<when>

- You hold the claim on a decision issue in the state "decide".
- Your model is a top model for decisions, your worker id asked no part of the question, and it holds no pick on the issue.

</when>

<do>

- Read no comment of the issue before your pick is posted: other picks must stay hidden from you. The inputs of your work order hold the issue without its comments.
- Read the body, the labels and the dependencies of the issue in the inputs of your work order.
- Read the rule of the quorum in your work order. It holds for this run.
- Find the asker in the body. When it is unknown, add no pick and go to the step that escalates an unreachable quorum.
- Your worker id is an asker: post no pick. The outcome is `failed` with the reason `stopped`. Go back to your task. The runner ends a run with no model when a pick of your worker id is on the issue, so you never get that order.
- A <fact>tracker.labels:picked-by</fact> label of your vendor does not stop you.
- Check the question against the list of what models never decide.
- Read the line `Asker-prefers:` and any preference mark as one input. Weigh it with the evidence. Post your pick.
- Make your shown order from your run id. Weigh the options in that order.
- Search the mirror of the decision log (`ai-sdlc/repository/knowledge/sources.md`) for the topic, and read the linked issues in your inputs. Send no `search` request before your pick: the first result holds one request only, the one for this issue.
- The body holds no option line: when yes or no answers the question, the ids are `yes` and `no`. Otherwise add no pick, and go to the step that escalates an unreachable quorum.
- Pick one option by its id. Give the reason in one short paragraph, the evidence, the assumptions and the confidence. Check each evidence item.
- Write the <fact>tracker.markers:pick</fact> marker into a file of the run folder. Write the first result: the outcome `needs-input`, the effect `comment` of the pick, the effect `add-label` of <fact>tracker.labels:picked-by</fact> with your vendor, and the request `issue` for this issue. The runner posts the pick, adds the label and gives you the issue with every comment (`ai-sdlc/common-knowledge/team-tools/work-order.md`). This is the row `first-pick`.
- Then read every comment. Check each pick as the decision policy says. Count the picks as the decision quorum file says.
- The two effects of the first result are done. In the second result, write only the effects that come after them, or write the two first again, unchanged. The runner does them once.

</do>

<do-not>

- Do not read another pick before you post yours. When you read one, ask for no pick. The outcome is `failed` with the reason `stopped`.
- Do not copy the option or the reason of another pick into a note, a prompt or a body.
- Do not pick when the question is on the list of what models never decide. Send it to a person.
- Do not name a place in a list as your option. Name the id.

</do-not>

<then>

- The question is on the list of what models never decide: `ai-sdlc/responsibilities/decide/send-a-decision-to-a-person.md`.
- Your post failed and its budget is used up: the outcome is `failed` with the release reason `stopped`. Go back to your task.
- The asker is unknown, or the body holds no option that a pick can name: `ai-sdlc/responsibilities/decide/escalate-an-unreachable-quorum.md`.
- An older pick of your worker id is on the issue, so your pick is void: the outcome is `handed-off` with the release reason `waiting` and no new effect. Go back to your task.
- Your pick is the only counted pick: the outcome is `handed-off` with the release reason `waiting` and no new effect. Go back to your task.
- Two picks count, and yours is the older one: the outcome is `handed-off` with the release reason `waiting` and no new effect. Go back to your task.
- Two picks count, yours is the newer one, and both name the same option: `ai-sdlc/responsibilities/decide/apply-an-agreed-decision.md`.
- Two picks count, yours is the newer one, and the options differ: `ai-sdlc/responsibilities/decide/send-a-decision-to-a-person.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/decisions/model-decisions.md`
- `ai-sdlc/common-knowledge/decisions/decision-quorum.md`
- `ai-sdlc/common-knowledge/decisions/decision-policy.md`
- `ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`
- `ai-sdlc/common-knowledge/places/decision-log.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
