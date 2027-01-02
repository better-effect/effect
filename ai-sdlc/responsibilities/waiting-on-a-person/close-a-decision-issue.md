# Close a decision issue

<when>

- The answer settles an open decision issue.
- Its enforcing issue exists.

</when>

<do>

- Post the <fact>tracker.markers:answer</fact> marker on the decision issue. It has the sentence `Recorded as <decision id>.`
- Remove the wait on a person. Close the issue. This is the row `decision-answer`.
- Post a link to the answer on each issue that depends on it.

</do>

<do-not>

- Do not close a decision issue that the answer does not settle.

</do-not>

<then>

- Next state: closed.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
