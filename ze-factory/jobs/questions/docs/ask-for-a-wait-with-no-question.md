# Ask for a wait with no question

<when>

- An item of the input file names this file as its page.
- The issue has the label <fact>tracker.labels:waiting-on-a-person</fact>, and no question is open on it.

</when>

<do>

- Read why the label is there: the newest <fact>tracker.markers:released</fact> marker, the comment before it and the body.
- When a written rule covers the case, post the <fact>tracker.markers:settled</fact> marker with the rule. The label stays, and a person takes it off.
- Otherwise post one question in the question format, with its number. End the comment with this exact line on its own.

```text
Asked by the job `questions`.
```

</do>

<do-not>

- Do not remove the label.
- Do not answer for a person.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/questions/question-format.md`
- `ai-sdlc/common-knowledge/questions/how-to-ask.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
