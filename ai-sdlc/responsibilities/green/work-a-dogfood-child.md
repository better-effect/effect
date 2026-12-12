# Work a dogfood child

## When

- The issue is a child of the dogfood epic.

## Do

- Run the first tool step on the target files. Commit.
- Run the agent tool step on the target files. Commit.
- Make your hand edits last, in their own commits.
- File an issue for each gap that you find in the tool.
- Put the dogfood line in the PR body, with a link to the first hand-edit commit.

## Do not

- Do not edit by hand before both tool steps ran.

## Then

- The child converts a source file: `ai-sdlc/responsibilities/green/list-a-converted-source-file.md`.

## Knowledge

- `ai-sdlc/common-knowledge/commands/dogfood-tool-steps.md`
- `ai-sdlc/common-knowledge/migration/convert-with-our-own-tools.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`
- `ai-sdlc/common-knowledge/tracker/tracking-issues.md`
