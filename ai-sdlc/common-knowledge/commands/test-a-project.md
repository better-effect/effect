# Test a project

- The director runs every test. A worker model reads the report and runs nothing.
- Before a red review the director runs each changed spec file, one by one, and writes `inputs/test-report.md` and the logs in `inputs/test-runs/`. The changed spec files are the `.spec.ts` files in `inputs/files-changed.txt`.
- For a run that the report lacks, end the turn with the outcome `needs-input` and a request `run-tests`: `specs` (1 to 10 spec paths), and optionally `at` (a commit of the branch), `base` (`origin/main`, `issue-branch` or `issue-branch-merged-with-main`) or `patch` (a diff that the director applies in a scratch worktree before the run). The director answers with `inputs/test-report-r<round>.md` and logs in `inputs/test-runs/`. It discards the scratch worktree at the end of the run.
- For a target of a project, send a request `run-target` with `target` (`test`, `typecheck`, `lint`, `build`, `changed-lint` or a test group `test-<name>`) and `project`. Add `patch` to run the target on your edits, and `base` to name the base of the scratch worktree. The director answers with `inputs/target-runs/r<round>-<n>-<project>-<target>.log`.
- The director installs and builds each new worktree, a scratch worktree too, the package `core` included. When a spec fails on a missing `dist` of another package, ask for the `build` target of that package with a `run-target` request, then ask for the spec again.
- A run that ends at its time limit gives no counts. Do not send the same request again: ask for fewer specs, or for one test group of the project.
- A spec file whose name ends in `.e2e.spec.ts` runs only in the `e2e` target, which has its own test config. A `run-tests` request finds no test in it and the report says so.
- A gate that is no allowed target, for example the format check or the doc samples: read its log in `inputs/gate-logs/` or the check of CI. No request starts it.
- Never `npx`.
- The branch holds GREEN commits of an earlier round: no stub throws at its head, so a run there proves no failure. The earlier RED READY is the newest <fact>tracker.markers:tests-ready</fact> marker posted before the first <fact>tracker.markers:implementation-ready</fact> marker of the item: its sha holds no GREEN commit. A newer RED READY round sits on top of GREEN commits and does not count. The `RED-SHA` line of the PR body is no such marker: after a GREEN round it can name a repair commit with GREEN commits below it. A commit with the type of an implementation (`ai-sdlc/common-knowledge/commands/commit-messages.md`), older than a sha, means that the sha holds GREEN code, and a run there proves no failure. When the item has no implementation-ready marker, for example because GREEN pushed code and then stopped with a plan gap, the newest tests-ready marker whose sha holds no GREEN commit counts. A tests-ready marker of a merge or a repair that GREEN commits come before does not count.
- In a red review the director already ran the changed specs on the tests commit of the earlier RED READY, and `inputs/test-report.md` says which commit each section ran on. In another state, ask for the run with a `run-tests` request and `at` set to that commit. The director runs it in a scratch worktree detached at that commit, so your own worktree stays as it is. Do not check out a commit in your own worktree and reset it back: the reset is a forbidden action (`ai-sdlc/common-knowledge/commands/forbidden-vcs-actions.md`).
- When main moved since the earlier RED READY and a case reads main, for example a count of the rules or a list of the presets, or a case imports a file that main added after that tests commit, the tests commit gives a failure for the wrong reason. Ask for a run with a `run-tests` request and `base` `issue-branch`, with a `patch` that reverts the GREEN source: write the patch from the diff of the first GREEN commit. Each new or changed case must fail because of a stub. When no RED commit changes a source file (RED committed no stub), the source of main is the stub tree: a new case fails on the missing export or the missing behaviour, and that is the expected failure. Do not write a stub by hand.
- A spec file that a merge of main changed on the branch keeps its version of the tests commit: the newer version can fail to typecheck there.
- Do not link the `node_modules` folder of the main clone into a scratch worktree: the director never does it, because the run then tests the wrong code.

<setup>

- `ai-sdlc/repository/setup/build.md`
- `ai-sdlc/setup/vcs.md`

</setup>
