# Worktree and pull request flow

1. <action>vcs:add-worktree</action> (RED creates the branch through the claim first, and later stages check it out).
2. In the worktree: fetch the clean-room reference once (command below; without it the clean-room check has nothing to compare with), then <action>build:install</action>, then <action>build:build-lint-plugin</action> (lint hosts load the built plugin), then <action>build:sync-website</action> (the website lint in the pre-push hook needs the generated `.astro` folder).
3. Commit with explicit paths. RED: one `test(...)` commit. GREEN: one or more `feat(...)` / `fix(...)` commits. No amend, no force push.
4. Preflight, then <action>vcs:push-branch</action>.
5. RED opens the PR as a draft ("open the draft pr"). GREEN marks it ready ("mark the pr ready"). A plan with no RED files: GREEN opens it ready ("open the pr without tests").
6. After `VERDICT: APPROVED`: "approve code" or a removed step, then "queue a merge" or a removed step. The merge queue merges, or ejects ("return a pr that failed to merge").
7. The agent removes its worktree after the merge (<action>vcs:remove-worktree</action>).

Gate inputs under `ai-plans/`:

- `ai-plans/rows` (behaviour ledger rows, read by the behaviour-coverage tool) is **tracked in version control**. The rows map ids to tests. RED writes no feature file.
- `ai-plans/upstream/effect-src` (the clean-room reference, read by the clean-room tool) is upstream code and is **never committed**. Every machine and CI fetch it at the pinned commit:

  - <action>vcs:fetch-clean-room-reference</action>

- Everything else in `ai-plans/` stays ignored by version control. `ai-plans/.frozen` (old hash manifests) is no longer needed. The old task files, plans and handoffs are archived on Drive (`ai-plans-2026-12-01-final.tgz`, job-state folder). Each issue names the task ids it replaces.

<setup>

- `ai-sdlc/setup/vcs.md`
- `ai-sdlc/setup/build.md`

</setup>
