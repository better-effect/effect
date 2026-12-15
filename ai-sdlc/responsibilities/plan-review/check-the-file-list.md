# Check the file list

<when>

- You review a plan.

</when>

<do>

- Check that the list is complete for the criteria. A file that the change needs and the list lacks, for example a file that imports a changed name, is a critical `[fix]` finding of the plan verdict. Post no `PLAN GAP` marker: that marker is for a gap found after plan review, in RED or GREEN.
- Check that each file has a full 5W1H block.
- Check that test files and implementation files are separate.
- Check that no file is in the spec mirror (`docs/architecture/**`, see `ai-sdlc/repository/knowledge/sources.md`).
- Check that the test side adds only declarations and stubs to source files. Report planned real logic there.
- When the approved plan uses a `red-files` block, run the RED-scope check on the RED head and confirm the block accounts for each extra path.
- When the PR body has a `RED-SHA` line, the specs are frozen. Read the specs on the PR head, and compare each change of the amended plan with them: an order, a title, a value or a name. A planned change that a frozen case contradicts needs a RED edit in the plan: the spec file is listed as a RED file with its 5W1H block, and the block gives the new case title and the exact new assertions, as `ai-sdlc/responsibilities/plan/amend-a-plan-for-a-plan-gap.md` says for a frozen path. Report a missing RED edit as a critical finding.
- A test repair: check that it plans a failing commit and then a fix commit, or names its evidence.
- A cleanup repair: check that it plans one commit and names its evidence.
- A plan without test files: check that the change has no behaviour that a test can check.

</do>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/check-the-standards.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/common-knowledge/pipeline/test-repair.md`
- `ai-sdlc/common-knowledge/pipeline/cleanup-repair.md`
- `ai-sdlc/repository/knowledge/planning.md`
- `ai-sdlc/repository/setup/build.md`

</knowledge>
