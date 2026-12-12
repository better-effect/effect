# Retire a duplicate session

## When

- A sweep runs.
- Two live sessions have one id.

## Do

- Keep the session that the sweep started. Otherwise keep the older one.
- Tell the other session to finish its pass, release its claims and stop.
- Log the "duplicate retired" marker.

## Do not

- Do not restart a retired session. A replacement gets the next free slot.

## Then

- Next state: one session for each id. Do this before every other session check.
- Go back to your task.

## Knowledge

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/team-tools/session-names.md`
