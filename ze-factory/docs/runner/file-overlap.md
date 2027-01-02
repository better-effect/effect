# File overlap before combining work

On 1 January 2027 the GitHub inventory contained 2,058 distinct open issues in better-effect/effect, excluding PRs. Of these, 1,605 named a tracked file and 1,562 shared at least one such file with another issue. There were 2,049 shared paths. Limiting matches to the same estimated target type left 746 issues in 1,159 file and type groups.

## Method

Read all pages of open issues. Extract slash-separated paths from titles and bodies, remove a leading ./ and trailing punctuation, and retain exact matches from git ls-files at 1630340f74. Count an issue once per file. Assign each file to the nearest enclosing package.json or the top-level folder outside a package. No issue carried a type label. Use only conventional title prefixes that map directly to a target type. Leave ambiguous test, refactor, chore and other prefixes unclassified. Exclude these from within-type matches. Repeat the measurement with actual labels after migration. Counts include parked work, tracking records, dependencies and references to common instructions. A reference does not prove that the file will change.

## By estimated target type

| Type         | Open | Named a file | Shared within type |
| ------------ | ---: | -----------: | -----------------: |
| unclassified | 1056 |          784 |                  0 |
| feat         |  355 |          237 |                225 |
| docs         |  329 |          286 |                264 |
| fix          |  318 |          298 |                257 |

## By package and estimated type

Count each issue once per package. The last column shows shared issue counts grouped by estimated type within that package.

| Package or folder                        | Named a file | Shared within type | Breakdown                  |
| ---------------------------------------- | -----------: | -----------------: | -------------------------- |
| `tools`                                  |          488 |                198 | feat 87, docs 70, fix 41   |
| `docs`                                   |          474 |                304 | docs 125, feat 120, fix 59 |
| `ai-sdlc`                                |          415 |                209 | docs 116, feat 67, fix 26  |
| `packages/lint`                          |          411 |                188 | fix 95, feat 75, docs 18   |
| `packages/cli`                           |          311 |                143 | feat 70, fix 59, docs 14   |
| `packages/tools/repo-checks`             |          232 |                 97 | feat 48, docs 36, fix 13   |
| `packages/kernel`                        |          142 |                 71 | feat 29, docs 22, fix 20   |
| `ze-factory`                             |          104 |                 65 | fix 27, feat 20, docs 18   |
| `packages/core`                          |           95 |                 29 | feat 18, docs 9, fix 2     |
| `ze-factory/domain/director`             |           84 |                 19 | feat 12, fix 7             |
| `ze-factory/apps/cli`                    |           54 |                 16 | feat 14, docs 2            |
| `packages/cache`                         |           44 |                 11 | feat 5, fix 4, docs 2      |
| `packages/schedule`                      |           41 |                 12 | fix 5, feat 4, docs 3      |
| `packages/wire`                          |           40 |                 14 | fix 7, feat 7              |
| `ze-factory/domain/work-order`           |           40 |                  8 | docs 8                     |
| `ze-factory/domain/effects`              |           40 |                 10 | docs 4, fix 3, feat 3      |
| `ze-factory/domain/claims`               |           39 |                 12 | feat 8, docs 2, fix 2      |
| `.github`                                |           38 |                 12 | feat 7, docs 5             |
| `ze-factory/domain/gates`                |           34 |                  3 | fix 3                      |
| `ze-factory/domain/process-rules`        |           33 |                 16 | feat 9, docs 7             |
| `packages/tools/io`                      |           32 |                  2 | feat 2                     |
| `.changeset`                             |           32 |                  0 |                            |
| `ze-factory/support/pick`                |           31 |                  8 | feat 6, fix 2              |
| `ze-factory/contracts/model`             |           29 |                  6 | feat 4, docs 2             |
| `ze-factory/apps/factory-board`          |           29 |                  6 | feat 6                     |
| `packages/sync`                          |           27 |                  4 | fix 4                      |
| `packages/kit`                           |           27 |                 16 | feat 8, fix 6, docs 2      |
| `packages/test`                          |           27 |                  5 | feat 5                     |
| `packages/schema`                        |           26 |                  8 | feat 4, docs 4             |
| `packages/tools/behaviour-coverage`      |           23 |                  2 | feat 2                     |
| `packages/tools/plan-readers`            |           22 |                  9 | fix 4, feat 3, docs 2      |
| `packages/tools/hooks`                   |           22 |                  6 | feat 3, fix 3              |
| `apps/website`                           |           21 |                 10 | feat 5, docs 3, fix 2      |
| `ze-factory/adapters/host-node`          |           20 |                  2 | fix 2                      |
| `ze-factory/adapters/tracker-github`     |           19 |                  5 | feat 5                     |
| `packages/tools/docs-nav`                |           18 |                  8 | fix 6, feat 2              |
| `ze-factory/support/testkit`             |           18 |                  4 | feat 4                     |
| `ze-factory/apps/worker-report`          |           17 |                  2 | feat 2                     |
| `ze-factory/domain/worktrees`            |           17 |                  3 | fix 3                      |
| `ze-factory/support/process-docs`        |           16 |                  9 | docs 7, feat 2             |
| `ze-factory/domain/jobs`                 |           16 |                  5 | fix 3, feat 2              |
| `ze-factory/domain/sessions`             |           15 |                  3 | feat 3                     |
| `packages/tools/clean-room`              |           15 |                  0 |                            |
| `packages/tools/plan-base-check`         |           15 |                  4 | docs 2, feat 2             |
| `packages/tools/lint-config`             |           15 |                  4 | feat 4                     |
| `(root)`                                 |           15 |                  4 | feat 2, docs 2             |
| `packages/tools/global-changes`          |           14 |                  4 | feat 2, fix 2              |
| `packages/tools/new-package`             |           13 |                  2 | feat 2                     |
| `ze-factory/adapters/telemetry`          |           13 |                  0 |                            |
| `ze-factory/adapters/git`                |           13 |                  0 |                            |
| `packages/tools/queue-verdict`           |           11 |                  2 | feat 2                     |
| `ze-factory/domain/heavy-queue`          |           11 |                  2 | feat 2                     |
| `packages/tools/release-version`         |           11 |                  0 |                            |
| `ze-factory/domain/state`                |           11 |                  0 |                            |
| `packages/sql-pg`                        |           10 |                  0 |                            |
| `ze-factory/apps/tap-bridge`             |            9 |                  0 |                            |
| `ze-factory/domain/eligibility`          |            9 |                  0 |                            |
| `packages/tools/preflight`               |            9 |                  0 |                            |
| `packages/tools/banned-words`            |            9 |                  0 |                            |
| `ze-factory/apps/registry`               |            9 |                  2 | feat 2                     |
| `ze-factory/contracts/harness`           |            9 |                  2 | fix 2                      |
| `packages/config`                        |            8 |                  0 |                            |
| `ze-factory/contracts/ports`             |            8 |                  4 | feat 4                     |
| `packages/tools/check-boundaries`        |            8 |                  2 | feat 2                     |
| `packages/tools/lint-parity`             |            8 |                  2 | feat 2                     |
| `ze-factory/jobs/pr-care`                |            7 |                  0 |                            |
| `ze-factory/jobs/main-care`              |            7 |                  3 | feat 3                     |
| `packages/tools/pr-size`                 |            7 |                  0 |                            |
| `ze-factory/domain/run-report`           |            7 |                  0 |                            |
| `packages/tools/lint-rules`              |            7 |                  2 | feat 2                     |
| `packages/tools/plan-shape`              |            7 |                  2 | fix 2                      |
| `ze-factory/domain/team-log`             |            6 |                  2 | feat 2                     |
| `ze-factory/adapters/otel-setup`         |            6 |                  0 |                            |
| `ze-factory/jobs/triage`                 |            5 |                  0 |                            |
| `ai-plans`                               |            5 |                  0 |                            |
| `packages/tools/dependencies-migration`  |            5 |                  0 |                            |
| `ze-factory/harnesses/claude`            |            5 |                  0 |                            |
| `ze-factory/harnesses/grok`              |            5 |                  0 |                            |
| `packages/tools/build-info-check`        |            4 |                  0 |                            |
| `ze-factory/jobs/polish`                 |            4 |                  0 |                            |
| `ze-factory/adapters/session-host-herdr` |            4 |                  2 | feat 2                     |
| `packages/tools/changed-files`           |            4 |                  0 |                            |
| `ze-factory/jobs/heal`                   |            4 |                  0 |                            |
| `ze-factory/harnesses/codex`             |            4 |                  0 |                            |
| `packages/tools/doc-samples`             |            4 |                  0 |                            |
| `ze-factory/adapters/tracing`            |            4 |                  0 |                            |
| `.claude`                                |            4 |                  3 | docs 3                     |
| `packages/tools/entry`                   |            4 |                  0 |                            |
| `ze-factory/harnesses/opencode`          |            4 |                  0 |                            |
| `packages/recipes`                       |            3 |                  2 | feat 2                     |
| `packages/tools/test-support`            |            3 |                  0 |                            |
| `ze-factory/support/pricing`             |            3 |                  0 |                            |
| `ze-factory/support/dependency-audit`    |            2 |                  0 |                            |
| `ze-factory/contracts/job`               |            2 |                  0 |                            |
| `.husky`                                 |            2 |                  0 |                            |
| `.vscode`                                |            2 |                  0 |                            |
| `packages/tools/package-check`           |            1 |                  0 |                            |
| `packages/tools/docs-ci-pins`            |            1 |                  0 |                            |
| `ze-factory/contracts/session-host`      |            1 |                  0 |                            |
| `ze-factory/apps/session-check`          |            1 |                  0 |                            |

## Decision

Use exact planned paths to find candidates. Package membership alone would include unrelated behavior changes and incidental references. Require independently verified mechanical types, compatible plans and current eligibility before combining. Count coverage per member after merge. Measure actual avoided PRs from completed batches separately.
