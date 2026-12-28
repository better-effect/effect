# Ask a question

<when>

- You cannot go on without a decision.
- The question is on the list of what models never decide.

</when>

<do>

- For a gate that fails only in files that equal the main branch, do first what `ai-sdlc/common-knowledge/gates/a-gate-fails-only-in-files-that-match-origin-main.md` says.
- Otherwise add the effect `comment` with the marker <fact>tracker.markers:question</fact>, in the question format, with ranked options.
- Name the line of the list that the question meets: `Never: <id>`. The runner files a question with no such line as a model decision.
- Commit your work in progress in the worktree. Add no effect `push`: the runner keeps a worktree that is not clean after a blocked run.
- Add the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact>. The outcome is `blocked` with the release reason `blocked`.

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
