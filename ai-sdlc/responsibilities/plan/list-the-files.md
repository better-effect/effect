# List the files of a plan

<when>

- You write the "How" section of a plan.

</when>

<do>

- List every file that the PR creates or changes. Put the test files first.
- Give each file a 5W1H block. When the blocks do not fit the issue body, give one block for each group of files and one line for each file with its own "What". Say so in the plan.
- A test file that the change deletes is a test file: list it with the test files. RED deletes it, because GREEN never edits a frozen path.
- When the change has no behaviour that a test can check: list no test files.
- When the bug is inside a frozen path: plan a test repair, with no implementation files.
- When the change only renames: plan a rename repair. List each old and new name in one file list.

</do>

<do-not>

- Do not leave out a file. The tests and the implementation may touch only listed files.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/plan/plan-the-migration.md`, when the plan touches a file that is not converted. Otherwise `ai-sdlc/responsibilities/plan/check-the-size.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/repository/knowledge/planning/files-a-plan-must-list.md`
- `ai-sdlc/common-knowledge/pipeline/test-repair.md`
- `ai-sdlc/common-knowledge/pipeline/rename-repair.md`

</knowledge>
