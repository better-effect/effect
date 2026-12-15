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

- Set up your worktree on the work branch of the issue.
- Read the plan, the frozen commit of the tests, and the spec.
- Change only the files that the plan lists. Follow the 5W1H block of each file.
- Bring each file that you touch up to the standards. File a new issue for a larger clean-up.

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

- When the change needs a file that the plan does not list, and no written convention of a one-line addition covers it: read `ai-sdlc/responsibilities/green/report-a-plan-gap.md`. A change of more than one line in such a file, for example a swap of three import lines, is a plan gap. A GREEN run on #1158 found this step only by a search (14 Dec).
- Next: `ai-sdlc/tasks/check-a-change-in-green.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/gates/gates.md`
- `ai-sdlc/common-knowledge/scope/green-scope.md`
- `ai-sdlc/common-knowledge/scope/green-never-edits-frozen-paths.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/code/ai-first.md`
- `ai-sdlc/common-knowledge/code/clean-room.md`
- `ai-sdlc/common-knowledge/code/doc-blocks-and-examples.md`
- `ai-sdlc/common-knowledge/code/every-decision-is-enforced.md`
- `ai-sdlc/common-knowledge/code/general.md`
- `ai-sdlc/common-knowledge/code/languages.md`
- `ai-sdlc/common-knowledge/code/naming-rule.md`
- `ai-sdlc/common-knowledge/code/no-as-type-assertions.md`
- `ai-sdlc/common-knowledge/code/no-comments-in-code-tests-or-tools.md`
- `ai-sdlc/common-knowledge/code/no-wildcard-module-syntax-anywhere.md`
- `ai-sdlc/common-knowledge/code/tests-have-no-bdd-text.md`
- `ai-sdlc/common-knowledge/code/the-word-adapter.md`
- `ai-sdlc/common-knowledge/code/third-party-packages.md`
- `ai-sdlc/common-knowledge/code/where-code-and-prose-live.md`
- `ai-sdlc/common-knowledge/standards.md`
- `ai-sdlc/common-knowledge/migration/border-folder.md`
- `ai-sdlc/common-knowledge/worktree.md`
- `ai-sdlc/common-knowledge/commands/branches.md`
- `ai-sdlc/common-knowledge/pipeline/rename-repair.md`

</knowledge>
