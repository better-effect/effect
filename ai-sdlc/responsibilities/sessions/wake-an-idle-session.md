# Wake an idle session

## When

- A session ended with the "idle" marker.
- A state that it can work has pickable work.

## Do

- Wake it with fresh context.
- Tell it to take the next item in the pick order.
- Tell a reviewer that only a critical finding blocks approval.

## Do not

- Do not wake a session that is busy. That can leave a duplicate.

## Then

- Next state: running.
- Go back to your task.

## Knowledge

- `ai-sdlc/common-knowledge/team-tools/sessions.md`
- `ai-sdlc/common-knowledge/claiming/pick-order.md`
