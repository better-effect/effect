# Escalate an unreachable quorum

<when>

- A decision issue in the state "decide" cannot reach its quorum: its asker is unknown, its body holds no option that a pick can name, two picks stand with no result, or two short passes in a row found the same shortage.
- It does not wait on a person, and it has no question without an answer.

</when>

<do>

- In a worker run, the runner reads the item again before each write. In a single-job session, read the issue again just before you write.
- Post one question in the question format. Name the asker vendor, the vendors of the picks, the vendors of the eligible slots, the missing count and the case. Give ranked options, for example a person decides the question, or a person adds a slot on a top model.
- Mark the decision issue as waiting on a person. This is the row `quorum-unreachable`.
- In a worker run, add the question as the effect `comment`, and the mark as the effect `add-label`.
- In a single-job session, post the question with <action>tracker:post-comment</action>, and add the label <fact>tracker.labels:waiting-on-a-person</fact> with <action>tracker:add-label</action>.
- Leave the items that wait for it as they are.
- In a worker run, the outcome is `handed-off` with the release reason `waiting`. A single-job session holds no claim, so it has nothing to release.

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
