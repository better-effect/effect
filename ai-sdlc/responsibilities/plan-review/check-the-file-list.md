# Check the file list

<when>

- You review a plan.

</when>

<do>

- Check that the list is complete for the criteria. A file that the change needs and the list lacks, for example a file that imports a changed name, is a critical `[fix]` finding of the plan verdict. Search for each kind of reader in the Readers line of `ai-sdlc/common-knowledge/planning/plan-sections.md`, and name all missing files in one finding. Post no `PLAN GAP` marker: that marker is for a gap found after plan review, in RED or GREEN.
- Check that each file has a full 5W1H block.
- Check that test files and implementation files are separate.
- Check that no file is in the spec mirror (`docs/architecture/**`, see `ai-sdlc/repository/knowledge/sources.md`).
- Check that the test side adds only declarations and stubs to source files. Report planned real logic there.
- Check the backbone section of the plan. Each changed type has its old, backbone and final type. Each caller of the old shape has a file block: a test caller for RED, another caller for GREEN. A named run shows that the backbone compiles. A missing part is a critical finding.
- When the approved plan uses a `red-files` block, confirm that the block accounts for each path that the default RED scope does not allow (`ai-sdlc/repository/knowledge/scope.md`). The runner runs the RED-scope check at the RED push.
- When the PR body has a `RED-SHA` line, the specs are frozen. Read the specs on the PR head, and compare each change of the amended plan with them: an order, a title, a value or a name. A planned change that a frozen case contradicts needs a RED edit block in the plan, with the new title and the exact assertions. Report a missing block as a critical finding.
- A test repair: check that it plans a failing commit and then a fix commit, or names its evidence.
- A cleanup repair: check that it plans one commit and names its evidence.
- A plan without test files: check that the change has no behaviour that a test can check.

</do>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/check-the-standards.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/planning/plan-sections.md`
- `ai-sdlc/repository/knowledge/stubs.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/common-knowledge/pipeline/test-repair.md`
- `ai-sdlc/common-knowledge/pipeline/cleanup-repair.md`
- `ai-sdlc/repository/knowledge/planning.md`
- `ai-sdlc/repository/setup/build.md`

</knowledge>
