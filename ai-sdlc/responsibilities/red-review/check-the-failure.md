# Check that the failure is honest

## When

- You review tests.

## Do

- Run the spec.
- Check that each new case fails because a stub throws.
- Report a failure from a typo, a wrong import, or an assertion that can never pass.
- Report a case that passes already, unless it is marked as a regression case, guards behaviour that the change can break, and each new behaviour still has a failing case.

## Then

- Next: `ai-sdlc/responsibilities/red-review/check-the-form.md`.

## Knowledge

- `ai-sdlc/common-knowledge/commands/test-a-project.md`
- `ai-sdlc/common-knowledge/commands/spec-files.md`
