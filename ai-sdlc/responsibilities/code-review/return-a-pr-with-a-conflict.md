# Return a PR with a conflict

<when>

- The PR conflicts with the main branch.

</when>

<do>

- Add the effect `comment` on the issue with the marker <fact>tracker.markers:conflict</fact>, not on the PR. The route of the next run reads the markers of the issue. A review that ends here adds no verdict.
- Add the effect `swap-state-label` from `code-review` to `green`, with the row `code-conflict`.
- The outcome is `handed-off` with the release reason `handoff`.

</do>

<then>

- Next state: green. A conflict wins over a failed check.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/commands/pr-state.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
