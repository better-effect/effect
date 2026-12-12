# Split a module over the limit

## When

- A module that the plan lists would pass the line limit.

## Do

- Move code into new sibling modules.
- Keep the public exports of the module exactly the same.
- List each new file in the PR body as a move-only split.

## Do not

- Do not change any logic in the move.

## Then

- Next: continue with `ai-sdlc/responsibilities/green/implement-a-change.md`.

## Knowledge

- `ai-sdlc/common-knowledge/scope/green-scope.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`
