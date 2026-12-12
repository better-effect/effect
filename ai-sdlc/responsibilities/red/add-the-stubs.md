# Add the stubs

## When

- The spec needs a declaration that does not exist yet.

## Do

- Add only type declarations and stubs, in the source files that the plan lists.
- When a declaration changes a public API: commit the generated API report and a changeset.

## Do not

- Do not write real logic.
- Do not edit the API report by hand.

## Then

- Next: `ai-sdlc/responsibilities/red/prove-the-tests-fail.md`.

## Knowledge

- `ai-sdlc/common-knowledge/commands/stubs.md`
- `ai-sdlc/common-knowledge/pipeline/red-scope.md`
- `ai-sdlc/common-knowledge/commands/generators.md`
