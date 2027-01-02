# Post an answer

<when>

- The answer settles the question on a work issue.
- The decision record and its enforcing issue exist.

</when>

<do>

- Post the <fact>tracker.markers:answer</fact> marker on the work issue. Link the decision record.
- When the answer names an issue that must close first, add it as a dependency of the work issue with <action>tracker:add-dependency</action>. The pick tool reads the dependencies, not the text of the answer.
- When the question has a number, the marker names it right after the colon, for example `Q<n> A`. One marker ends one question.
- Remove the wait on a person. The marker then ends with the sentence <fact>tracker.labels:wait-removed</fact>.
- Move the issue to the state that the answer names (<fact>tracker.labels:swap</fact>). This is the row `answer-moves`.

</do>

<do-not>

- Do not post an answer that the person did not give.

</do-not>

<then>

- Next state: the state that the answer names.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
