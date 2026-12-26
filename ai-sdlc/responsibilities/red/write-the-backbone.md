# Write the backbone

<when>

- The plan is approved, and the tests of this round are not finished.

</when>

<contract>

- inputs: the approved plan, with its backbone section and the file blocks of RED: the issue.
- changes:
  - artifact: the types, the stubs and the generated files, on the work branch.
  - commit: the backbone, before the test commit.
- retry: read-back: the branch log before a second change, and the files of your worktree before a second write.
- done-when: the follow-up of the director names the backbone commit, or the plan needs none.
- judgment: model: the types and the stubs.

</contract>

<do>

- Do not merge main, also when the plan asks for it. The runner merges it before your order. When the order holds `inputs/main-conflicts.md`, clear the conflict as that file says.
- When the plan needs no backbone: write nothing here. When an earlier round left one, write only what the plan changed.
- Write the new types. Write each new function as a stub. A changed type of an existing function takes the old shape and the new shape. Use only the files that the plan lists for RED. `ai-sdlc/repository/knowledge/stubs.md` gives the forms and the generated files.
- Send it as a `change` of its own, with the message form for a backbone: `needs-input`, no effect, no request. The repository must compile and build. Fix what the follow-up names. Its new head is the `base` of the test commit.

</do>

<do-not>

- Do not write logic or a test here.

</do-not>

<then>

- The hook or a gate refuses the backbone of the plan: `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md`.
- Otherwise: `ai-sdlc/responsibilities/red/write-failing-tests.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/stubs.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/common-knowledge/commands/commit-messages.md`
- `ai-sdlc/common-knowledge/pipeline/system-change.md`

</knowledge>
