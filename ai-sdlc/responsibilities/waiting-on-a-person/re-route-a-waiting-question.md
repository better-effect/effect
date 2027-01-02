# Re-route a waiting question

<when>

- A sweep runs, or an item of the questions job names this file.
- An open issue waits on a person, and the selected question still has no <fact>tracker.markers:answer</fact> or <fact>tracker.markers:settled</fact> marker.
- The issue has no agreed model decision and no label <fact>tracker.labels:decided-by-models</fact>.

</when>

<do>

- With an input file of the questions job, take only its items that name this file. In a sweep, take the oldest such issues first and go on to the end of the list.
- When the question has a number, write it right after the first colon of the settled marker, for example `SETTLED by model-decisions: Q<n> goes to decision #<n>`.
- In a sweep, select the newest question. In a questions job, use only the number and text of the question supplied by the item. Read the issue again. If that question changed, was answered or was settled, skip it. Never substitute another question. Follow `ai-sdlc/routes/when-you-need-a-decision.md` for it, as the worker that asked it should have done.
- When a written rule settles the question, take the step the rule names. Follow the order below for the marker and the label. Example: a frozen test or a file that the plan does not list is a plan gap. Post the <fact>tracker.markers:plan-gap</fact> marker and move the issue to plan. A hook that cannot run at RED because a source line is missing is a plan gap too: `ai-sdlc/repository/knowledge/stubs.md`.
- When models may decide it, file the model decision and make the item depend on the decision issue with <action>tracker:add-dependency</action>. Use the number of that decision in the settled marker.
- A case that models never decide keeps the label. With an input file of the questions job, write nothing on it, also when the question has no line `Never:`.
- In a sweep, post the <fact>tracker.markers:settled</fact> marker and remove the label <fact>tracker.labels:waiting-on-a-person</fact> with <action>tracker:remove-label</action> after the marker. With an input file of the questions job, leave the label in place. File the decision or the plan gap first, and post the settled marker as your last comment on the issue. A later text holds the label. When nothing on the issue is left for a person, end the marker with the sentence <fact>tracker.labels:wait-removed</fact>. The job removes the label 2 hours later when it has the rights `take-wait-off` and `take-settled-wait-off`. Without them the label stays, and the question queue shows that a marker stands. When something is left, or when you do not know, leave the sentence out.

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

</knowledge>
