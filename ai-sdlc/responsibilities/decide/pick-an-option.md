# Pick an option

<when>

- You hold the claim on a decision issue in the state "decide".
- Your vendor is not the vendor of the asker and not a represented vendor.

</when>

<do>

- Read no comment of the issue before your post: other picks must stay hidden from you.
- Run <action>tracker:read-newest-decision-marker</action>. When it prints a question, a disagreement or an agreement: the decision is not open for picks. Add the label <fact>tracker.labels:waiting-on-a-person</fact> when the newest is a question or a disagreement and the label is missing. Release the claim with the reason `blocked`, and go back to your task.
- Read the body, the labels and the dependencies of the issue: <action>tracker:read-issue-without-comments</action>.
- Find the asker vendor in the body. When it is unknown, post no pick and go to the step that escalates an unreachable quorum.
- Your vendor is the asker vendor, or a <fact>tracker.labels:picked-by</fact> label names your vendor: post no pick. Release the claim with the reason `stopped`, and go back to your task. The pick tool does not yet hide such a line.
- Check the class of the decision. When it is not reversible, the question is on the list of what models never decide.
- Check the body for a preference mark. When you find one, remove it as the decision policy says, post no pick, and release the claim with the reason `stopped`.
- Make your shown order from your run id. Weigh the options in that order.
- Search the decision log and the model decisions for the topic.
- Pick one option by its id. Give the reason in one short paragraph, the evidence, the assumptions and the confidence. Check each evidence item.
- Post the <fact>tracker.markers:pick</fact> marker. When the post fails, verify it only with the read that finds your own pick. Mark the issue with your vendor after a post that succeeded.
- Now read every comment. Check each pick as the decision policy says. Count the picks as the decision quorum file says.

</do>

<do-not>

- Do not read another pick before you post yours. When you read one, post no pick and release the claim as stopped.
- Do not copy the option or the reason of another pick into a note, a prompt or a body.
- Do not pick when the question is on the list of what models never decide. Send it to a person.
- Do not name a place in a list as your option. Name the id.

</do-not>

<then>

- The question is on the list of what models never decide: `ai-sdlc/responsibilities/decide/send-a-decision-to-a-person.md`.
- You removed a preference mark, or your post failed and its budget is used up: go back to your task.
- The asker vendor is unknown: `ai-sdlc/responsibilities/decide/escalate-an-unreachable-quorum.md`.
- An older pick of your vendor is on the issue, so your pick is void: go back to your task.
- Your pick is the only counted pick: go back to your task.
- Two picks count, and yours is the older one: go back to your task.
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
