# Write failing tests

## When

- You hold the claim on an issue in the red state.
- The issue has an approved plan.

## Do

- Set up your worktree on the work branch of the issue.
- Read the plan. Change only the test files that it lists.
- Write the spec from the acceptance criteria.
- Write one case for each behaviour. Give it a title in plain words, in our own words.
- Cover the valid, the invalid and the exceptional paths.
- Put the reference to the source behaviour in the title or in the ledger row.

## Do not

- Do not write the implementation.
- Do not copy an upstream test. Read it for behaviour only.
- Do not write a header comment or a feature file.
- Do not edit the changed-lint list.

## Then

- Next: `ai-sdlc/responsibilities/red/add-the-stubs.md`.

## Knowledge

- `ai-sdlc/common-knowledge/commands/spec-files.md`
- `ai-sdlc/common-knowledge/scope/red-scope.md`
- `ai-sdlc/common-knowledge/code/clean-room.md`
- `ai-sdlc/common-knowledge/code/no-comments-in-code-tests-or-tools.md`
- `ai-sdlc/common-knowledge/worktree.md`
- `ai-sdlc/common-knowledge/commands/branches.md`
