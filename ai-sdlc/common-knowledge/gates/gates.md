# Gates

- **Local machine**
  - What runs: the local preflight below (affected projects and repository gates), before every push
  - Who waits: the agent
- **Pull request**
  - What runs: the parallel jobs of `.github/workflows/ci.yml` (below): `nx affected` over the same targets, base `origin/main`. `changed-lint`, the full rule set on the files changed against `origin/main`. The `frozen-tests` check against `RED-SHA`, or, without one, that the PR changes no frozen path. `red-scope` checks the RED commit files against RED scope only when the PR body has a `RED-SHA`
  - Who waits: the reviewer picks the PR only when CI is green
- **Merge queue**
  - What runs: the targets of the full `build.full-check` on the `merge_group` commit, run as the parallel jobs of `.github/workflows/merge-queue.yml` (below; the workflow sets error mode with #1731). The job `verdict`, with the step `Code verdict on every queued pull request`, fails a PR with no successful `review/verdict` on its head (#1972)
  - Who waits: nobody. The queue merges or ejects

Local preflight, in the worktree: the affected projects and the repository gates, as PR CI runs them. The preflight must finish in under 5 minutes. Never add `--skip-nx-cache` to any command, in a doc or in a run.

All worktrees of one clone share one build cache, `<main repo>/.nx/cache`. The build tool keys an entry on the input files, so a hit in a second worktree means the same inputs already passed. One agent tool sets the cache directory by itself. In any other tool, set it by hand before the first `build.run-target` command:

- `build.set-cache-directory`

A task that the cache wrongly hides is a bug in that task's inputs. File it as its own issue and do not bypass the cache. The split of the `tools` tests into packages (epic #2592 and its per-tool issues) is the planned fix for the slowest tasks.

- `build.build-lint-plugin`
- `build.affected`
- `build.repository-gates` (clean-room must print "0 shared lines")
- `build.no-stubs-check` (GREEN and later (Q97))
- `build.red-scope-check` (RED and RED review)
- `build.frozen-tests-check` (GREEN and later (no RED files: the base sha of "open the pr without tests"))

<setup>

- `ai-sdlc/setup/build.md`

</setup>
