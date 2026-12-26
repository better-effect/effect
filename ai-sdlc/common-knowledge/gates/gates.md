# Gates

- **Local machine**
  - What runs: the fast local gates, before every push of RED or GREEN. At RED the local gate `red-proof` proves the failing tests. The full preflight runs in CI at GREEN
  - Who waits: the runner
- **Pull request**
  - What runs: the parallel jobs of `.github/workflows/ci.yml` (below): `nx affected` over the same targets, base `origin/main`. The job `Verdict` fails until the head has a successful `review/verdict` status, so `CI` stays red until the code review approves the head (`inputs/pr-checks.json` lists every check. The runner reads the logs of the other failed checks into `inputs/failed-logs/`, and <action>tracker:list-pr-checks</action> leaves both out in a single-job session). `changed-lint`, the full rule set on the files changed against `origin/main`. `red-scope` checks the RED commit files against RED scope only when the PR body has a `RED-SHA`
  - Who waits: the reviewer. `Verdict`, and the `CI` that fails only with it, are red until the review approves: they hold back no review. When another check is red, the reviewer reviews nothing and returns the PR to GREEN
- **Merge queue**
  - What runs: the same jobs of `.github/workflows/ci.yml` as on the pull request, on the `merge_group` commit. `nx affected` compares that commit with `origin/main`, so it runs every project that the queued PRs change. The job `Verdict` fails a group with a PR that has no successful `review/verdict` on its head. One file for both events means a PR with a green `CI` check passes the queue too
  - Who waits: nobody. The queue merges or ejects

Local preflight, in the worktree: <action>build:preflight</action>. It runs the affected projects and the repository gates, as PR CI runs them. The preflight must finish in under 5 minutes. That is a goal for the gates, not a time to stop a run. Under load a preflight can take 30 minutes or more, and its spec runs can print nothing for many minutes while their child processes work. Do not stop a preflight because it is slow or silent. Never add `--skip-nx-cache` to any command, in a doc or in a run.

A person or a measurement runs the lines of the list below, each one alone. <action>build:affected</action> runs the test target of each affected project, so the spec suite of a project, for example the lint tests, is a part of the preflight and needs no run of its own. CI runs the same targets. At GREEN the local gates are the fast ones, and the preflight of CI on the pushed head is the heavy gate. A red CI sends the item back to GREEN. At RED CI is red on purpose, so a local gate must prove the failing tests. The gate `red-proof` does this. It runs only the specs that the RED commits change, each in its package. Each new case must fail on a stub or on an assertion. A new case that passes is a finding, unless its name has `[regression]`. At least one new case, or one old case on a stub, must fail. An old case whose new expected value fails on an assertion is accepted, and it does not count as that failure: such a RED adds a new failing case too. A spec that does not load, or a case that times out, is a finding too. The full preflight runs in CI at GREEN.

In the report of a test run of a plan measure or of a throwaway GREEN, a file that timed out is asked for again alone with a `run-tests` request. A file that passes alone passes the gate: the cause was the load.

The runner runs its own gates before each push, in this order. At RED: `clean-tree`, `has-commits`, `remote-moved`, `main-merge`, `closed-folders`, `test-ids`, `red-scope`, `clean-room`, `vocabulary`, `red-proof`, `red-lint-types`, `red-repository` and `red-coverage`. At GREEN: `clean-tree`, `has-commits`, `remote-moved`, `main-merge`, `closed-folders`, `frozen-paths`, `clean-room`, `vocabulary`, `lint-types`, `api-report` and `green-repository`. The key `localGates` of the config of the director lists the gates of a stage that run locally, and it wins over this list. A stage with no key runs all its gates. The config of the repository leaves the preflight out of the list of GREEN, so CI runs it. The list of RED has `red-proof` in place of the preflight. A list of RED must hold `preflight` or `red-proof`. A stage with no key runs the preflight, and at RED the RED proof runs inside it. A plan hand-off runs `plan-base` and `closed-folders`. The first gate that fails stops the gates of that round. The runner sends its follow-up. At RED the group `no-stubs` of the preflight is expected to fail, so the runner does not check it. CI checks it at GREEN. The gate `main-merge` checks that the head merges with `origin/main`, and makes no merge in the worktree. At RED it fails when a frozen path conflicts. The gate `closed-folders` refuses a new file in a folder of `tools/config/closed-folders/closed-folders.json`. The gate `frozen-paths` checks that GREEN changed no frozen path. The gate `lint-types` runs the format check, changed-lint, and the lint and the type check of the affected projects. It runs no test. The gate `api-report` checks the API reports of the affected packages. The gate `green-repository` runs the clone check, the behaviour coverage, the banned words, the generated paths, the lint rule rows and the docs samples. The gate `red-lint-types` runs the lint, the type check and the build of the affected projects. The gate `red-coverage` runs the behaviour coverage at RED. The gate `test-ids` refuses a test id that the branch adds and another case already has. The gate `red-repository` checks the format, and it checks `changed-lint` in the files that GREEN may not edit. A gate that fails for a cause of the runner (the tool crashed, hung, ran out of output room, refused its command line or is missing) costs no round of the model.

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
