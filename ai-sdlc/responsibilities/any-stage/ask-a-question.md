# Ask a question

<when>

- You cannot go on without a decision.
- The question is on the list of what models never decide.

</when>

<do>

- For a gate that fails only in files that equal the main branch: first do the merge steps for that case.
- Otherwise add the effect `comment` with the marker <fact>tracker.markers:question</fact>, in the question format, with ranked options.
- Add the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact>.
- Commit your work in progress and add the effect `push`, when the list of allowed effects of your work order holds `push`.
- The outcome is `blocked` with the release reason `blocked`.

</do>

<do-not>

- Do not wait. Take another item.
- Do not decide it yourself.
- Do not work around it.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`
- `ai-sdlc/common-knowledge/questions/question-format.md`
- `ai-sdlc/common-knowledge/questions/a-gate-failure.md`
- `ai-sdlc/common-knowledge/questions/ai-first.md`
- `ai-sdlc/common-knowledge/gates/a-gate-fails-only-in-files-that-match-origin-main.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
