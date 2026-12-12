# Check a move-only split

## When

- The PR body lists a file as a move-only split.

## Do

- Check that the file holds only code that moved from a listed module.
- Check that no logic changed.
- Check that the public exports of the module are the same before and after.

## Then

- Next: continue with `ai-sdlc/responsibilities/code-review/check-the-mechanics.md`.

## Knowledge

- `ai-sdlc/common-knowledge/commands/pr-state.md`
- `ai-sdlc/common-knowledge/scope/green-scope.md`
