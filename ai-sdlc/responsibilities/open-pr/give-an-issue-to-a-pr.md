# Give an issue to a PR

<when>

- A sweep runs.
- An open PR closes no issue, or its issue has no state.

</when>

<do>

- Create the issue, or attach one.
- Put `Closes #<n>` on line 1 of the PR body. The runner links a PR to its issue by line 1 only.
- Post the <fact>tracker.markers:adopted-pr</fact> marker.
- Move the issue to plan (<fact>tracker.labels:swap</fact>). This is the row `adopt-a-pr`.

</do>

<do-not>

- Do not adopt a sync PR that was returned. The sync task owns it.
- Do not adopt the open process PR (branch `docs/polish-…`). The polish pass owns it, and its polish issue has no state on purpose.

</do-not>

<then>

- Next state: plan. After plan review, the author works on the branch of that PR.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/review/sync-pr.md`

</knowledge>
