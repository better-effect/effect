# Gates

- **Local machine**
  - What runs: the local preflight below (affected projects and repository gates), before every push
  - Who waits: the agent
- **Pull request**
  - What runs: the parallel jobs of `.github/workflows/ci.yml` (below): `nx affected` over the same targets, base `origin/main`. The job `Verdict` fails until the head has a successful `review/verdict` status, so `CI` stays red until the code review approves the head (<action>tracker:list-pr-checks</action> leaves both out). `changed-lint`, the full rule set on the files changed against `origin/main`. The `frozen-tests` check against `RED-SHA`, or, without one, that the PR changes no frozen path. `red-scope` checks the RED commit files against RED scope only when the PR body has a `RED-SHA`
  - Who waits: the reviewer picks the PR only when CI is green
- **Merge queue**
  - What runs: the same jobs of `.github/workflows/ci.yml` as on the pull request, on the `merge_group` commit. `nx affected` compares that commit with `origin/main`, so it runs every project that the queued PRs change. The job `Verdict` fails a group with a PR that has no successful `review/verdict` on its head (#1972). One file for both events means a PR with a green `CI` check passes the queue too (#3406)
  - Who waits: nobody. The queue merges or ejects

Local preflight, in the worktree: the affected projects and the repository gates, as PR CI runs them. The preflight must finish in under 5 minutes. That is a goal for the gates, not a time to stop a run. Under load a preflight can take 30 minutes or more, and its spec runs can print nothing for many minutes while their child processes work. Do not stop a preflight because it is slow or silent. Keep the beat of your claim while it runs. A run is hung only when no process of its tree changes in two lists of the tree 5 minutes apart: no new process id and no change in the time of any process. A GREEN run stopped a silent preflight after 16 minutes, released the claim as `blocked` and lost the run (#839, 14 Dec). Never add `--skip-nx-cache` to any command, in a doc or in a run. Run the preflight in a shell without the token of <action>tracker:export-token</action>: a spec of the push checks (`PC-RED-06`) fails when the token is set. Start your beat loop in its own shell. A GREEN run on #3058 exported the token for the beat loop and its first preflight failed (14 Dec).

All worktrees of one clone share one build cache, `<main repo>/.nx/cache`. The build tool keys an entry on the input files, so a hit in a second worktree means the same inputs already passed. One agent tool sets the cache directory by itself. In any other tool, set it by hand before the first command of the build tool, <action>build:build-lint-plugin</action> included (#664):

- <action>build:set-cache-directory</action>

Run every line of the list below that names your stage. <action>build:affected</action> runs the test target of each affected project, so the spec suite of a project, for example the lint tests, is a part of the preflight and needs no run of its own. CI runs the same targets, but it does not stand in for the local run: a GREEN worker skipped the affected run because CI was green (#3120, 13 Dec).

A spec file that times out in the preflight while the machine is under load, also with the message `Worker did not start within <n>ms` (#2277, 13 Dec), or a case of a lint spec whose spawned linter ends with `ETIMEDOUT` (#2898, #2220, 14 Dec). The same holds for a test run of a plan measure or of a throwaway GREEN: rerun only the files that timed out with <action>build:test-files-with-node</action>. They pass alone: the cause was the load. Name the files and the rerun in your hand-off. They fail alone: the failure is real. Fix it like any other failure. A rerun replaces no other part of the preflight.

A task that the cache wrongly hides is a bug in that task's inputs. File it as its own issue and do not bypass the cache. The split of the `tools` tests into packages (epic #2592 and its per-tool issues) is the planned fix for the slowest tasks.

- <action>build:build-lint-plugin</action>
- <action>build:affected</action>
- <action>build:repository-gates</action> (clean-room must print "0 shared lines". In a worktree, the clean-room target finds no upstream copy: it prints `warning: upstream not found` and exits 0. That is no pass. Run <action>build:clean-room-check-in-a-worktree</action> with the upstream copy of the main clone (<action>vcs:main-clone-root</action> prints its root).)
- <action>build:no-stubs-check</action> (GREEN and later (Q97))
- <action>build:red-scope-check</action> (RED and RED review)
- <action>build:vocabulary-check</action> (all stages. It is a step of CI, not a part of the repository gates. A RED commit with a test line that it reports fails CI.)
- <action>build:frozen-tests-check</action> (GREEN and later. The commit of the tests is the `RED-SHA` line of the PR body (`ai-sdlc/common-knowledge/tracker/pr-body-lines.md`), not a RED commit that you find in the log or in the issue. No RED files: the base sha of "open the pr without tests")

<setup>

- `ai-sdlc/setup/build.md`
- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
