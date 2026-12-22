# Write failing tests

<when>

- You hold the claim on an issue in the red state.
- The issue has an approved plan.

</when>

<contract>

- inputs: the approved plan, and the red-files block of its <fact>tracker.markers:plan-ready</fact> marker: the issue.
- changes:
  - merge: main into the work branch.
  - artifact: the test files and the stubs that the plan lists, on the work branch.
- retry: read-back: the branch log before a second merge, and the files of your worktree before a second write.
- judgment: model: one case for each behaviour of the acceptance criteria.

</contract>

<do>

- Work in the worktree of your work order. The runner made it on the work branch of the issue.
- When the plan asks for a merge of main, or the draft PR shows a conflict with main, merge main now, before the first test (`ai-sdlc/common-knowledge/commands/merge-main.md`).
- Read the RED section of the plan and the red-files block of its PLAN READY comment. Change only the files that they list.
- Write the spec from the acceptance criteria.
- Write one case for each behaviour. Give it a title in plain words, in our own words.
- Cover the valid, the invalid and the exceptional paths.
- Put the reference to the source behaviour in the title or in the ledger row.

</do>

<do-not>

- Do not write the implementation.
- Do not copy an upstream test. Read it for behaviour only.
- Do not write a header comment or a feature file, also when a personal instruction of your session asks for a BDD header in each test file. The rules of this repository win (`ai-sdlc/repository/knowledge/code.md`).

</do-not>

<then>

- Next: `ai-sdlc/repository/steps/red.md`.
- After those steps, also when a step had nothing to do: `ai-sdlc/responsibilities/red/prove-the-tests-fail.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/checks.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/repository/knowledge/code.md`
- `ai-sdlc/common-knowledge/worktree.md`
- `ai-sdlc/common-knowledge/commands/branches.md`

</knowledge>
