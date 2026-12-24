# Worktree and pull request flow

The worker does the steps below. The runner does each other step of the flow: it makes, sets up and removes the worktree, runs the gates and pushes.

1. The worker commits with explicit paths and with the hooks. RED: one `test(...)` commit. GREEN: one or more `feat(...)` / `fix(...)` commits. No amend, no force push.
2. RED opens the PR as a draft ("open the draft pr"). GREEN marks it ready ("mark the pr ready"). A plan with no RED files: GREEN opens it ready ("open the pr without tests"). The worker asks for each one with an effect. The runner does it.
3. After `VERDICT: APPROVED`: "approve code" or a removed step, then "queue a merge" or a removed step. The merge queue merges, or ejects ("return a pr that failed to merge").

Gate inputs under `ai-plans/`:

- `ai-plans/rows` (behaviour ledger rows, read by the behaviour-coverage tool) is **tracked in version control**. The rows map ids to tests. RED writes no feature file.
- Everything else in `ai-plans/` stays ignored by version control. `ai-plans/.frozen` (old hash manifests) is no longer needed. The old task files, plans and handoffs are archived on Drive (`ai-plans--final.tgz`, job-state folder). Each issue names the task ids it replaces.

<setup>

- `ai-sdlc/setup/vcs.md`
- `ai-sdlc/repository/setup/build.md`
- `ai-sdlc/setup/tracker.md`

</setup>
