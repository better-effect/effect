# Commit generator output

## When

- Your change leaves the committed output of a generator stale.

## Do

- Run the generator.
- Commit its output in its own commit.
- Name the generator command in the PR body.

## Do not

- Do not edit the output by hand.
- Do not mark new paths as generated. That needs a planned file entry.

## Then

- Next: continue with `ai-sdlc/responsibilities/green/implement-a-change.md`.

## Knowledge

- `ai-sdlc/common-knowledge/commands/generators.md`
- `ai-sdlc/common-knowledge/scope/green-scope.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`
