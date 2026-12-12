# Reopen a waiting process PR

## When

- A sweep runs.
- A PR was closed as a second process PR.
- The PR that it waited for is merged or closed, and no other open PR changes a process doc.

## Do

- Remove the dependency that was added to its issue.
- Reopen the PR.
- Move its issue to green.
- Post the "process PR reopened" marker.

## Then

- Next state: green. The author merges the main branch, runs the preflight and hands off.
- Go back to your task.

## Knowledge

- `ai-sdlc/common-knowledge/scope/one-process-pr-at-a-time.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
