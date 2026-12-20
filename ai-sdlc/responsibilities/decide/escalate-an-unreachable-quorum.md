# Escalate an unreachable quorum

<when>

- A decision issue in the state "decide" cannot reach its quorum: its asker vendor is unknown, or its run of short passes reached the limit.
- It does not wait on a person, and it has no question without an answer.

</when>

<do>

- Read the issue again just before you write.
- Post one question in the question format. Name the asker vendor, the represented vendors, the vendors of the roster and the missing count. Give ranked options, for example a person decides the question, or a person adds a slot of a missing vendor. Add it as the effect `comment`.
- Mark the decision issue as waiting on a person, as the effect `add-label`.
- Leave the items that wait for it as they are.
- In a worker run, the outcome is `handed-off` with the release reason `waiting`.

</do>

<do-not>

- Do not post a disagreement marker. No two picks disagree.
- Do not name the option or the reason of a pick in the question.
- Do not ask a second question while the first one waits.
- Do not pick an option yourself.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/decisions/decision-quorum.md`
- `ai-sdlc/common-knowledge/questions/question-format.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
