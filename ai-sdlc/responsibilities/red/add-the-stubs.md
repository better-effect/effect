# Add the stubs that the backbone lacks

<when>

- The spec needs a declaration that the backbone does not hold.

</when>

<contract>

- changes:
  - artifact: the missing types and stubs and their generated files, on the work branch.
- retry: read-back: the files of your worktree before a second write.
- judgment: model: the declarations and the stubs.

</contract>

<do>

- Add only the missing types and stubs, in the files that the plan lists, in the forms of the backbone. They go into the test commit.
- Run no generator: for each generated file, do as `ai-sdlc/responsibilities/green/commit-generator-output.md` says.
- When the plan does not list the file, or the gate `red-scope` refuses it: add no `push`, and report a plan gap.

</do>

<do-not>

- Do not write real logic.

</do-not>

<then>

- Next: go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/stubs.md`
- `ai-sdlc/common-knowledge/commands/red-scope-check.md`

</knowledge>
