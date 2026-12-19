# Gates

- **Local machine**
  - What runs: the local preflight below (affected projects and repository gates), before every push of RED or GREEN
  - Who waits: the runner
- **Pull request**
  - What runs: the parallel jobs of `.github/workflows/ci.yml` (below): `nx affected` over the same targets, base `origin/main`. The job `Verdict` fails until the head has a successful `review/verdict` status, so `CI` stays red until the code review approves the head (<action>tracker:list-pr-checks</action> leaves both out). `changed-lint`, the full rule set on the files changed against `origin/main`. `red-scope` checks the RED commit files against RED scope only when the PR body has a `RED-SHA`
  - Who waits: the reviewer picks the PR only when CI is green
- **Merge queue**
  - What runs: the same jobs of `.github/workflows/ci.yml` as on the pull request, on the `merge_group` commit. `nx affected` compares that commit with `origin/main`, so it runs every project that the queued PRs change. The job `Verdict` fails a group with a PR that has no successful `review/verdict` on its head. One file for both events means a PR with a green `CI` check passes the queue too
  - Who waits: nobody. The queue merges or ejects

Local preflight, in the worktree: the affected projects and the repository gates, as PR CI runs them. The runner runs it when a result holds the effect `push`, and sends each failure back to the worker as a follow-up with its log. The preflight must finish in under 5 minutes. That is a goal for the gates, not a time to stop a run. Under load a preflight can take 30 minutes or more, and its spec runs can print nothing for many minutes while their child processes work. Do not stop a preflight because it is slow or silent. The runner keeps the claim alive while it runs. A run is hung only when no process of its tree changes in two lists of the tree 5 minutes apart: no new process id and no change in the time of any process. Never add `--skip-nx-cache` to any command, in a doc or in a run. The runner runs the preflight in a shell without the token of <action>tracker:export-token</action>: a spec of the push checks (`PC-RED-06`) fails when the token is set.

All worktrees of one clone share one build cache, `<main repo>/.nx/cache`. The build tool keys an entry on the input files, so a hit in a second worktree means the same inputs already passed. One agent tool sets the cache directory by itself. In any other tool, set it by hand before the first command of the build tool, <action>build:build-lint-plugin</action> included:

- <action>build:set-cache-directory</action>

The runner runs the lines of the list below that name the state. A worker runs a line only in a scratch worktree, as a measurement. <action>build:affected</action> runs the test target of each affected project, so the spec suite of a project, for example the lint tests, is a part of the preflight and needs no run of its own. CI runs the same targets, but it does not stand in for the local run: a GREEN worker skipped the affected run because CI was green.

A spec file can time out in the preflight while the machine is under load, also with the message `Worker did not start within <n>ms`, or a case of a lint spec whose spawned linter ends with `ETIMEDOUT`. The runner reruns only the files that timed out, each alone. A file that passes alone passes the gate: the cause was the load. A file that fails alone fails the gate, and the runner sends a follow-up: the failure is real, so fix it like any other failure. A rerun replaces no other part of the preflight. In a test run of a plan measure or of a throwaway GREEN, rerun the files that timed out with <action>build:test-files-with-node</action> in the same way.

A task that the cache wrongly hides is a bug in that task's inputs. File it as its own issue and do not bypass the cache. The split of the `tools` tests into packages (epic and its per-tool issues) is the planned fix for the slowest tasks.

- <action>build:build-lint-plugin</action>
- <action>build:affected</action>
- <action>build:repository-gates</action> (a gate of this repository can need more than its exit code: `ai-sdlc/repository/knowledge/checks.md`).
- <action>build:no-stubs-check</action> (GREEN and later)
- <action>build:red-scope-check</action> (RED and RED review)
- <action>build:lint-api-gate</action> (all stages. It is a step of CI, not a part of the repository gates. The `lint:api` rules on the public names: a finding in a file that the PR changes fails it, any other finding is a warning.)
- <action>build:docs-samples-check</action> (all stages. It is a step of CI. A finding in a docs or README file that the PR changes fails it, any other finding is a warning.)
- <action>build:api-doc-gate</action> (a part of the `api-report` target that <action>build:affected</action> runs. An undocumented export is a warning, and fails when its source file is a changed path.)
- <action>build:behaviour-coverage-check</action> (a part of the repository gates. A behaviour row with no test is a warning, and fails when the package of the row has a changed `src` or `test` file or a changed rows file.)
- <action>build:vocabulary-check</action> (all stages. It is a step of CI, not a part of the repository gates. A finding in a file that the PR changes fails it. A finding in any other file is a warning.)

<setup>

- `ai-sdlc/repository/setup/build.md`
- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
