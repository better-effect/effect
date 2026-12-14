# Worktree and pull request flow

1. <action>vcs:add-worktree</action> (RED creates the branch through the claim first, and later stages check it out).
2. In the worktree: do not fetch the clean-room reference. The check reads the copy of the main clone, as `ai-sdlc/common-knowledge/commands/clean-room-check.md` says; fetch it there once when it is missing (command below). Then <action>build:install</action>, then <action>build:build-lint-plugin</action> (lint hosts load the built plugin), then <action>build:sync-website</action> (the website lint in the pre-push hook needs the generated `.astro` folder).
3. Commit with explicit paths. RED: one `test(...)` commit. GREEN: one or more `feat(...)` / `fix(...)` commits. No amend, no force push.
4. Preflight, then <action>vcs:push-branch</action>. Another session can push to `issue-<n>` during your claim, for example a merge of main. Before the push, fetch the branch. When it holds commits that you do not have, stop your push, merge the remote branch into your commits, run the gates again on the merged tree, and push without force. A GREEN run on #2277 did this with no rule for it (14 Dec).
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
