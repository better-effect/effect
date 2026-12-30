# Implement a change

<when>

- You hold the claim on an issue in the green state.
- The issue has an approved plan.

</when>

<contract>

- changes:
  - artifact: the files that the plan lists, on the work branch.
  - issue: a new issue for a larger clean-up.
- invariants: the frozen paths: their digest equals their digest at the frozen commit (`ai-sdlc/common-knowledge/scope/green-never-edits-frozen-paths.md`). A changed frozen fixture fails the exit check. The same change with the same digest passes.
- retry: read-back: the files of your worktree and the open issues, before a second attempt.
- judgment: model: the code of each listed file, and whether a clean-up is larger.

</contract>

<do>

- Work in the worktree of your work order. The runner made it on the work branch of the issue.
- Read the plan, the frozen commit of the tests, and the spec.
- Change only the files that the plan lists. Follow the 5W1H block of each file.
- Bring each file that you touch up to the standards. Add the effect `file-issue` for a larger clean-up.

</do>

<do-not>

- Do not edit a frozen path.
- Do not edit a file that the plan does not list.
- Do not special-case the inputs of a test.
- Do not read test state from the source.
- Do not weaken a gate, a budget, an allow list or a lint rule.
- Do not put an airlock call outside the airlocks folder or the kernel.

</do-not>

<then>

- When the change needs a file that the plan does not list, and no written convention of a one-line addition covers it: read `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md`. A change of more than one line in such a file, for example a swap of three import lines, is a plan gap.
- Next: `ai-sdlc/tasks/check-a-change-in-green.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/gates/gates.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/common-knowledge/scope/green-never-edits-frozen-paths.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/repository/knowledge/code.md`
- `ai-sdlc/repository/knowledge/sources.md`
- `ai-sdlc/repository/knowledge/migration.md`
- `ai-sdlc/common-knowledge/worktree.md`
- `ai-sdlc/common-knowledge/commands/branches.md`
- `ai-sdlc/common-knowledge/pipeline/rename-repair.md`

</knowledge>
