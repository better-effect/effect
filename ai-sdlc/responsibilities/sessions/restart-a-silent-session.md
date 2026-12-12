# Restart a silent session

## When

- A sweep runs.
- A session runs, does not wait, and has shown no activity for longer than the silence limit.

## Do

- Interrupt it.
- Restart it with fresh context and its brief.
- Free its expired claims.

## Then

- Next state: running.
- Go back to your task.

## Knowledge

- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/team-tools/sessions.md`
