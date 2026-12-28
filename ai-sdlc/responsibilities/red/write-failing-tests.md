# Write failing tests

<when>

- You hold the claim on an issue in the red state.
- The issue has an approved plan.

</when>

<contract>

- inputs: the approved plan, and the red-files block of its <fact>tracker.markers:plan-ready</fact> marker: the issue.
- changes:
  - artifact: the test files that the plan lists, on the work branch.
- retry: read-back: the files of your worktree before a second write.
- judgment: model: one case for each behaviour of the acceptance criteria.

</contract>

<do>

- Work in the worktree of your work order. Change only the files that the RED section of the plan and the red-files block of its PLAN READY comment list. A new file that they put in a closed folder (`ai-sdlc/repository/knowledge/scope.md` names the list) is a plan gap: the gate `closed-folders` refuses it.
- Write one case for each behaviour of the acceptance criteria, and for each rule, limit, message and table row that the plan states. When a criterion says "each" or "either", each form has its own case or row. The title is in plain words, in our own words.
- Cover the valid, the invalid and the exceptional paths, with the empty input, a limit at its value and one past it.
- For each case, name one wrong implementation that must fail it: it does nothing, returns an empty or constant value, handles only the first element, ignores an option, swaps two values, or does a step too late. When it passes the case, change the case.
- Compare the whole value, list or message with its exact text (`toBe`, `toStrictEqual`), not a part (`toContain`, `toMatch`, `toMatchObject`), a length or an exit code alone.
- For a rule about a list or an order, use two or more elements with different values. Two inputs that the criterion separates have different values. No input equals its default or its index.
- Change one cause in each invalid case. For "never" and "before", let the fake record each call, and assert its arguments and its place.
- The test does not do the act, or write the value, that it checks. Two missing values are equal: assert first that the value is there.
- Give each new case an id that no other case has: search all spec files, as `ai-sdlc/repository/knowledge/checks.md` says.
- Use only the new shape of a changed type, also in each helper and fixture that the plan lists.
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
