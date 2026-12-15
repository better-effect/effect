# Convert a touched test file

<when>

- You wrote the failing tests.

</when>

<contract>

- changes: artifact: each touched test file that the plan marks for conversion, on the work branch.
- retry: read-back: the files of your worktree before a second write.
- judgment: model: the converted form of each file.

</contract>

<do>

- This file is for a test file that you touch and that the plan marks for conversion. When there is none: do nothing here.
- Convert the whole file in the test commit.
- In a dogfood child: run our own tools first.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red/add-the-stubs.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/migration/scope.md`
- `ai-sdlc/repository/knowledge/migration/convert-with-our-own-tools.md`
- `ai-sdlc/repository/knowledge/commands/dogfood-tool-steps.md`

</knowledge>
