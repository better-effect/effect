# Return a PR with open threads

<when>

- The verdict is approved.
- A review thread is not resolved, a PR comment has no answer, or a formal request for changes stands.

</when>

<do>

- Add the effect `comment` with the marker <fact>tracker.markers:not-ready</fact>. List the threads and comments. For the single minor repair pass, group the unanswered finding IDs here.
- Add the effect `swap-state-label` from `code-review` to `green`, with the row `code-open-threads`.
- The outcome is `handed-off` with the release reason `handoff`.

</do>

<do-not>

- Do not count this as a new review round.
- Do not send it to a person.

</do-not>

<then>

- Next state: green.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/merge-ready.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
