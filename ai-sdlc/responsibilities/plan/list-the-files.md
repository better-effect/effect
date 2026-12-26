# List the files of a plan

<when>

- You write the "How" section of a plan.

</when>

<do>

- List every file that the PR creates or changes. Put the test files first.
- Give each file a 5W1H block. When the blocks do not fit the issue body, give one block for each group of files and one line for each file with its own "What". Say so in the plan.
- A test file that the change deletes is a test file: list it with the test files. RED deletes it, because GREEN never edits a frozen path.
- When you have the planned source edits as a patch, run all tests of the projects that they touch before the hand-off. Ask with one `run-target` request for each project: the target `test`, the `patch`, and the `base` `origin/main`. A run of the specs that you name yourself does not show the spec that you forgot. Each failed case is a file that changes with yours: list its spec, its fixture or its generated file, or change the plan. Name the runs in the measurements of the plan. When you have no patch, write in the plan that these tests did not run on the change.
- When the change adds or changes a type or a function, write the backbone section of the plan. Send the backbone as a `patch` of its own, and ask for the target `typecheck` of each project that calls a changed function. The backbone must compile before RED starts.
- When the patch adds or moves a file, or changes a type that another project imports, also ask for the target `typecheck` of that project.
- When the change has no behaviour that a test can check: list no test files. Write the line `RED files: none` in the plan.
- When the bug is inside a frozen path: plan a test repair, with no implementation files.
- When the change only renames: plan a rename repair. List each old and new name in one file list. Write the line `RED files: none` in the plan.

</do>

<do-not>

- Do not leave out a file. The tests and the implementation may touch only listed files.

</do-not>

<then>

- Next: `ai-sdlc/repository/steps/plan.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/planning/plan-sections.md`
- `ai-sdlc/repository/knowledge/stubs.md`
- `ai-sdlc/repository/knowledge/planning.md`
- `ai-sdlc/common-knowledge/pipeline/test-repair.md`
- `ai-sdlc/common-knowledge/pipeline/rename-repair.md`

</knowledge>
