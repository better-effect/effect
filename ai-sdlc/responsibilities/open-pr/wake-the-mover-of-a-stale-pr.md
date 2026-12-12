# Wake the mover of a stale PR

## When

- The watch runs.
- A PR has had no activity for longer than the limit.

## Do

- Wake its mover: the author, or a fresh reviewer.
- For a PR with a conflict: wake its author to merge the main branch.

## Do not

- Do not merge or queue the PR yourself.

## Then

- Next state: the same.
- Go back to your task.

## Knowledge

- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/team-tools/sessions.md`
