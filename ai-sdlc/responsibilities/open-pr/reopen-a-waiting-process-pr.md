# Reopen a waiting process PR

<when>

- A sweep runs.
- A PR was closed as a second process PR.
- The PR that it waited for is merged or closed, and no other open PR changes a process doc.

</when>

<do>

- Remove the dependency that was added to its issue.
- Reopen the PR.
- Move its issue to green.
- Post the <fact>tracker.markers:process-pr-reopened</fact> marker.

</do>

<then>

- Next state: green. The runner merges the main branch before the run of the author, and runs the gates at the push.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/scope/one-process-pr-at-a-time.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
