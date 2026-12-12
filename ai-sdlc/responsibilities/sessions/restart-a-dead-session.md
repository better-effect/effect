# Restart a dead session

## When

- A sweep runs.
- A session failed, was interrupted, or ended without the "idle" marker.

## Do

- Free its claims. Post the "released" marker with the reason "agent dead".
- Restart it with fresh context and its brief.

## Do not

- Do not restart a session that was retired as a duplicate.

## Then

- Next state: running.
- Go back to your task.

## Knowledge

- `ai-sdlc/common-knowledge/team-tools/sessions.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
