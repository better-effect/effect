# Re-route a waiting question

<when>

- A sweep runs.
- An open issue waits on a person, and no <fact>tracker.markers:answer</fact> marker follows its newest question.
- The issue has no agreed model decision and no label <fact>tracker.labels:decided-by-models</fact>.

</when>

<do>

- Take the oldest such issues first. Stop after <fact>limits:re-route</fact>.
- Read its newest question again. Follow `ai-sdlc/routes/when-you-need-a-decision.md` for it, as the worker that asked it should have done.
- A written rule settles it: post the <fact>tracker.markers:settled</fact> marker, remove the label <fact>tracker.labels:waiting-on-a-person</fact> with <action>tracker:remove-label</action>, and take the step that the rule names. Example: a frozen test or a file that the plan does not list is a plan gap. Post the <fact>tracker.markers:plan-gap</fact> marker and move the issue to plan. A hook that cannot run at RED because a source line is missing is a plan gap too: `ai-sdlc/repository/knowledge/stubs.md`.
- Models may decide it: post the <fact>tracker.markers:settled</fact> marker first: `SETTLED by model-decisions: the question goes to decision #<n>`. Then file the model decision, remove the label <fact>tracker.labels:waiting-on-a-person</fact> with <action>tracker:remove-label</action>, and make the item depend on the decision issue with <action>tracker:add-dependency</action>.
- Only a case that models never decide keeps the label.

</do>

<do-not>

- Do not answer for a person.
- Do not settle a case that no written rule covers.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>
