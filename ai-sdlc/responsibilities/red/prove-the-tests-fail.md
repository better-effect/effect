# Prove that the tests fail

## When

- The spec and the stubs are written.

## Do

- Run the tests of the project. Each new case must fail because of a stub.
- Check that the type check, the lint and the format check pass.
- Run the test-scope check. Keep its result for the PR body.
- Mark a case that passes already as a regression case.

## Do not

- Do not accept a failure from a compile error or a broken import.

## Then

- Next: `ai-sdlc/responsibilities/red/check-your-claim-before-a-push.md`.

## Knowledge

- `ai-sdlc/common-knowledge/commands/test-a-project.md`
- `ai-sdlc/common-knowledge/commands/red-scope-check.md`
- `ai-sdlc/common-knowledge/commands/spec-files.md`
