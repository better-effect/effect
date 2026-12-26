# File a model decision

<when>

- You cannot go on without a decision.
- No decision in the decision log, no agreed model decision and no written rule settles the case.

</when>

<do>

- When the question is on the list of what models never decide: stop here. A person decides it.
- When an open decision issue asks it: file none, add only the dependency.
- Write the line `Searched: <paths>`: where you searched for a rule.
- Set the class of the decision. The class does not stop the decision.
- Add the effect `file-issue` for one decision issue, with an `id`, the title, the body file and the labels. Give the question, the options with their ids and evidence in neutral words, the class and the rollback path, your vendor and the items that wait for it.
- Write 2 to 5 option lines, each as `ai-sdlc/common-knowledge/decisions/decision-policy.md` says: ``- `<id>`: <the option>``. A body with prose only gets no valid pick. For a question that yes or no answers, write the two options `yes` and `no` with what each one changes.
- When you cannot write two options, no choice is open: file no decision. That is the line `person-acts` of the list of what models never decide.
- Write the line `Asker-vendor:` with your vendor. The runner adds the line `Asker-worker:` with your worker id. In a single-job session, write that line yourself.
- Put the decision issue in the state "decide": its labels in the effect hold the stage label of that state (<fact>tracker.labels:decide</fact>), the label of the kind decision (<fact>tracker.labels:kind-decision</fact>) and the label of a decision by models (<fact>tracker.labels:decided-by-models</fact>).
- Add the effect `add-dependency` with the decision issue as the blocker (the `id` of the `file-issue` effect) for each item that waits for it.
- Commit your work in progress in the worktree. Add no effect `push`: the runner keeps a worktree that is not clean after a blocked run.

</do>

<do-not>

- Do not pick an option yourself.
- Do not rank the options in their lines. Name the option you prefer only in the line `Asker-prefers: <id>`.
- Do not wait for the picks. Take another item.
- Do not work around the question.

</do-not>

<then>

- The question is on the list of what models never decide: `ai-sdlc/responsibilities/any-stage/ask-a-question.md`.
- The decision blocks the next step of your run: the outcome is `blocked` with the release reason `blocked`. Go back to your task.
- The decision is a finding of your verdict: go back to your task. The verdict step names the outcome.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`
- `ai-sdlc/common-knowledge/decisions/model-decisions.md`
- `ai-sdlc/common-knowledge/decisions/decision-policy.md`
- `ai-sdlc/common-knowledge/questions/question-format.md`
- `ai-sdlc/common-knowledge/places/decision-log.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
