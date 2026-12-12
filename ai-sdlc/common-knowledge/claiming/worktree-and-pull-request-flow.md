# Worktree and pull request flow

1. `git fetch origin && git worktree add../effect-wt/issue-<n> issue-<n>` (RED creates the branch through the claim first, and later stages check it out).
2. In the worktree: fetch the clean-room reference once (command below; without it the clean-room check has nothing to compare with), then `pnpm install --frozen-lockfile --prefer-offline`, then `pnpm nx run-many -t build -p lint` (lint hosts load the built plugin).
3. Commit with explicit paths. RED: one `test(...)` commit. GREEN: one or more `feat(...)` / `fix(...)` commits. No amend, no force push.
4. Preflight, then `git push origin issue-<n>`.
5. RED opens the PR as a draft ("open the draft pr"). GREEN marks it ready ("mark the pr ready"). A plan with no RED files: GREEN opens it ready ("open the pr without tests").
6. After `VERDICT: APPROVED`: "approve code" or a removed step, then "queue a merge" or a removed step. The merge queue merges, or ejects ("return a pr that failed to merge").
7. The agent removes its worktree after the merge (`git worktree remove`).

Gate inputs under `ai-plans/`:

- `ai-plans/rows` (behaviour ledger rows, read by `tools/scripts/behaviour-coverage.ts`) is **tracked in git**. The rows map ids to tests. RED writes no feature file (DL-216). The old ones under `ai-plans/bdd` stay frozen until the DL-216 cleanup (#1089) deletes them.
- `ai-plans/upstream/effect-src` (the clean-room reference, read by `tools/scripts/clean-room-check.ts`) is upstream code and is **never committed**. Every machine and CI fetch it at the pinned commit:

  ```sh
  git clone --filter=blob:none https://github.com/Effect-TS/effect.git ai-plans/upstream/effect-src && git -C ai-plans/upstream/effect-src checkout 713030eef4e7151d84fde7cdd122917988b2bae9
  ```

- Everything else in `ai-plans/` stays git-ignored. `ai-plans/.frozen` (old hash manifests) is no longer needed. The old task files, plans and handoffs are archived on Drive (`ai-plans-2026-12-01-final.tgz`, job-state folder). Each issue names the task ids it replaces.
