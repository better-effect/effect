# Setup: the build tool

- The build tool is Nx, run through pnpm. Repository checks are Node scripts.
- The host has no `timeout` command (`ai-sdlc/repository/setup/toolchain.md`). Do not wrap an action in it: the wrapped run exits 127. Start a long action in the background and use the time limit of your session tool.
- In the main clone, each Nx target can fail on duplicate project names: the session tool keeps its own worktrees under `.claude/worktrees/`, and Nx reads their projects too. Do not edit `.nxignore` or `.gitignore`: they are tracked files. Run the action in your worktree under `.worktrees/`, or in a detached one on `origin/main` (<action>vcs:add-worktree-at-commit</action>, then <action>build:install</action>).
- The key of an action is not the name of an Nx target. Use the command of the action. For example `no-stubs-check` runs the target `tools:no-stubs`, and `frozen-tests-check` runs a script, not a target.

<actions>

- `run-target`: `pnpm nx <target> <project>`
- `run-package-binary`: `pnpm dlx <package>` Never `npx`.
- `install`: `pnpm install --frozen-lockfile --prefer-offline`
- `stop-daemon`: `pnpm nx daemon --stop` Run it in the worktree whose daemon you stop. It stops the daemon of the build tool for that worktree only.
- `install-hooks`: `pnpm run prepare` Then `.husky/_/pre-push` must exist in the worktree. Without that folder, a push runs no pre-push hook and prints nothing.
- `build-lint-plugin`: `pnpm nx run-many -t build -p lint` It also builds `@better-effect/kernel`. A new worktree needs it before the lint tests, the pre-commit hook and the clean-room tool; without it they fail on a missing `dist`.
- `build-core`: `pnpm nx run-many -t build -p core` A new worktree needs it before a spec that imports `@better-effect/core`, for example the vocabulary spec. `build-lint-plugin` does not build core. Without it, the first case fails on a missing module.
- `build-tool-declarations`: `pnpm exec tsc -b packages/tools/<tool>/tsconfig.lib.json` Run it after a change to the source of a tool package and before the type check of `tools/tsconfig.spec.json`. That check reads the built `out-tsc` declarations of the tool packages, not their source. With old declarations, a wrong call in a spec gives no error.
- `sync-website`: `pnpm nx run website:sync` Run it once in a new worktree. Without it, `website:lint` fails in the pre-push hook. A tree with no `apps/website` folder, for example a branch from before the website moved into this repository, has no `website` project, and the command fails with `Cannot find project 'website'`. Skip it there. After a merge of main brings the folder, run it.
- `test-project`: `pnpm nx test <project>` It takes one project. `pnpm nx test a b c` runs `a:test` and gives the other words to the test runner as filters.
- `build-projects`: `pnpm nx run-many -t build -p <project>,<project>` It builds several projects. `pnpm nx build <a> <b>` is wrong: the build tool gets `<b>` as an argument and refuses it.
- `test-projects`: `pnpm nx run-many -t test -p <project>,<project>` It tests several projects.
- `run-targets`: `pnpm nx run-many -t <target>,<target> -p <project>,<project>` It runs each target in each project, for example `typecheck` in `lint` and `cli`. `pnpm nx run lint:typecheck cli:typecheck` is wrong: the build tool gets `cli:typecheck` as an argument (TS6053). The `typecheck` target checks each config that the `tsconfig.json` of the project references, the spec config (`tsconfig.spec.json`) too. Use it for the type check of the specs.
- `test-one-file`: `pnpm nx test core -- test/op.spec.ts` Options of the build tool, such as `--output-style=static`, go before `--`. The test runner gets every word after `--`. The words after `--` select spec files inside each task. They do not select tasks: a project with many test tasks, such as `tools`, still runs all of them. For a fast rerun of one or a few spec files, use `test-files-with-node`, not the build tool.
- `test-files-with-node`: from the project folder, `node <main clone>/node_modules/@rstest/core/bin/rstest.js run <spec files>` Sample: `cd tools && node ../node_modules/@rstest/core/bin/rstest.js run scripts/test/red-scope-plan.spec.ts`. The `../node_modules` of the sample is the main clone. From a folder two levels deep, such as `packages/lint`, the root is `../../node_modules`. In a worktree with no `node_modules` folder, give the absolute path of the main clone, which `main-clone-root` in `ai-sdlc/setup/vcs.md` prints. A relative `../node_modules` from a worktree under `.worktrees/` points into that worktree, not to the main clone. Plain node starts each process many times faster than the pnpm shim. Use it for a rerun of a few spec files, not for a gate. When an import of a workspace package fails to resolve its built output, run `node --conditions=@better-effect/source` in place of `node`.
- `affected`: `pnpm nx affected -t lint,typecheck,test,e2e,build,size,dist-scan,api-report --base=origin/main` It takes no `-p` or `--projects`: the words go on to the tools of the targets. To run targets in some projects only, use `run-targets`.
- `plan-base-check`: `NX_DAEMON=false pnpm nx run tools-plan-base-check:run --output-style=static --args="--issue <n>"` It reads the `Base:` line and the files of the plan on issue <n>, and prints each listed file that changed on main since that sha, with the PR that changed it. It exits 0 when none changed. Run it in a worktree under `.worktrees/`, not in the main clone: in the main clone it can fail on duplicate project names, as the top of this file says. When running the script directly, pass `--guide ai-sdlc/common-knowledge/planning/plan-sections.md`; the build target supplies this argument through its project configuration. It reads only the paths that the file list writes in full. It misses a file that the plan names only in a link or by a short name under a folder heading: for each of those, run <action>vcs:changed-since</action> by hand.
- `repository-gates`: `pnpm nx run-many -t format-check,boundaries,clean-room,changed-lint,pr-size -p tools` The clean-room target must print "0 shared lines".
- `full-check`: `STUBS=error pnpm check`
- `no-stubs-check`: `STUBS=error pnpm nx run tools:no-stubs`
- `changed-lint`: `pnpm nx run tools:changed-lint` It loads the built packages that the changed files import. In a new worktree, `build-lint-plugin` is not enough: run `build-core` first. When it still fails on a missing `dist` of another package, build that package with `run-target` (core, wire and cli). Add `--output-style=static` when you read the result: without it, the line `changed-lint: <n> findings` can fall outside the end of the log that you read.
- `format-check`: `pnpm nx run tools:format-check`
- `format-files`: `pnpm exec oxfmt <paths>`
- `red-scope-check`: `node --conditions=@better-effect/source tools/scripts/check-red-scope.ts <commit of the tests>`
- When checking files allowed by an approved `red-files` block, also set `GITHUB_TOKEN`, `GITHUB_REPOSITORY`, `GITHUB_HEAD_REF` and `PR_BODY` from that pull request.
- `red-scope-check-with-plan`: `GITHUB_TOKEN="$(gh auth token)" GITHUB_REPOSITORY=better-effect/effect GITHUB_HEAD_REF=<PR branch> PR_BODY="$(gh pr view <pr> -R better-effect/effect --json body -q .body)" node --conditions=@better-effect/source tools/scripts/check-red-scope.ts <commit of the tests>` It sets all four variables in one command. Before the draft PR exists, give `PR_BODY="Closes #<n>"` and `GITHUB_HEAD_REF=issue-<n>`: the check reads only the `Closes #<n>` line of the body. A run that prints `the approved red-files list was not read` missed one of them: run it again.
- `frozen-tests-check`: `node --conditions=@better-effect/source tools/scripts/check-tests-frozen.ts <commit of the tests> --committed` Run it in a worktree on the head of the PR branch: it compares the commit of the tests with the checked-out head. From the main clone on `origin/main` it can exit 1 while the head passes.
- `clean-room-check`: `pnpm nx run tools:clean-room`
- `vocabulary-check`: `pnpm nx run-many -t vocabulary -p tools --output-style=static` The same command as the `Vocabulary check` step of CI. It reads the names of the source, the specs and the docs against `tools/scripts/vocabulary.json` and `tools/scripts/vocabulary-allow.json`.
- `clean-room-check-in-a-worktree`: `node packages/tools/clean-room/src/main.ts --upstream <main clone>/ai-plans/upstream/effect-src` The skip prints `warning: upstream not found at <path>; clean-room check skipped` and exits 0. The tool imports the built `@better-effect/kernel`: run `build-lint-plugin` in the worktree first. Without the build, it fails on a missing `dist`.
- `api-map`: `pnpm nx run tools:api-map`
- `export-migration`: `pnpm nx run tools:export-migration` It writes the pages of `docs/migration/exports` from the committed bundles. The spec `render-export-migration.spec.ts` (`[EM-13]`) fails while they are stale.
- `api-map-check`: `node --conditions=@better-effect/source tools/scripts/api-map.ts --check` It prints "api-map: <n> files in docs/api-map are current".
- `doc-pages`: `pnpm nx run tools:doc-pages --output-style=static -- --package <folder>` The folder is the name of the folder under `packages/`, for example `wire`, not `packages/wire`. Give `--package` once for each package. The target builds `core` first.
- `doc-samples-check`: `pnpm nx run tools:doc-samples --output-style=static` The same check as the `doc-samples` gate of CI. It type-checks and runs every TypeScript sample of `packages/*/docs/*.md` and `docs/recipes/**/*.md`. The target builds the packages first.
- `doc-pages-check`: `pnpm nx run tools:doc-pages --output-style=static -- --check --package <folder>` It prints "doc-pages: 0 problems".
- `api-report-write`: `pnpm nx run <project>:api-report-write` It writes the API report of one package. For several packages, use `run-targets` with the target `api-report-write`, for example for `lint` and `cli`.
- `kit-reexports`: `node --conditions=@better-effect/source tools/scripts/kit-reexports.ts --write` It writes `packages/kit/src/<package>.ts` from the exports of each package. With `--check` in place of `--write`, it prints each stale file and exits 1.
- `gate-bundle`: `pnpm nx run tools:gate-bundle` It rebuilds `tools/gates/check-pr-frozen.mjs` from its sources. `gate-bundle.spec` fails while the committed bundle differs.
- `write-vocabulary-table`: `node tools/scripts/vocabulary-check.ts --write` It regenerates `docs/naming/vocabulary-table.md` from `tools/scripts/vocabulary.json`.
- `render-rules-page`: `node tools/scripts/render-rules-page.ts --write`
- `lint-presets`: `pnpm --filter @better-effect/lint run gen:presets` It writes the generated oxlint presets of the lint package.
- `lint-repo-config`: `pnpm --filter @better-effect/lint run gen:repo-config` It writes `.oxlintrc.json`.
- `lint-catalogue`: `pnpm --filter @better-effect/lint run gen:catalogue` It writes the generated catalogue files of the lint package.
- `migration-guide`: `pnpm nx run tools:migration-guide` It writes the migration guide and `docs/agent-guide/llms-migration.txt`.
- `render-rules-page-check`: `node tools/scripts/render-rules-page.ts --check` The script needs `--check` or `--write`. Without one, it prints its usage and fails.
- `pr-frozen-check`: `PR_BODY="$(gh pr view <pr> -R better-effect/effect --json body -q.body)" PR_DRAFT=false BASE_SHA="$(git rev-parse origin/main)" node tools/gates/check-pr-frozen.mjs` The same check as the frozen-tests job of CI. It reads the `RED-SHA` line of the PR body. Without the three variables it refuses to run. Fetch main first.
- `banned-words-check`: `pnpm nx run tools:banned-words --output-style=static`
- `behaviour-coverage-check`: `pnpm nx run tools:behaviour-coverage --output-style=static` It fails when a `[B-<id>]` test id has no row in the behaviour ledger.
- `jscpd-check`: `pnpm nx run tools:jscpd --output-style=static`
- `test-ids-check`: `node --conditions=@better-effect/source tools/scripts/check-test-ids.ts` It reads the specs of `packages/lint/test/rules`; `--specs <folder>` names another folder. It prints "check-test-ids: <n> rule ids named in <n> spec files". No gate runs it: not the hooks, not CI. At RED it can report a rule id that GREEN adds to the catalogue, or a rule with no running test yet. List each such line in the hand-off as expected at RED. Any other line is a defect of RED: fix it.
- `run-tool-script`: `node --conditions=@better-effect/source tools/scripts/<script>.ts <arguments>` Use the flag for every script under `tools/scripts`. Without it, an import of a workspace package reads the built output or fails. Sample: `render-migration-guide.ts`.
- `set-cache-directory`: `export NX_CACHE_DIRECTORY="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.nx/cache"` Claude Code sets it through the `SessionStart` hook in `.claude/settings.json`. Codex, Gemini and a plain shell do not.
- When a pre-push hook fails with an Nx SQLite foreign-key error, retry with a private `NX_CACHE_DIRECTORY` for the worktree. Put that folder in your scratchpad directory, outside the worktree: a folder inside the worktree makes the format check fail on it. Do not skip the hook.
- `process-trace`: `pnpm nx run tools:process-trace --logs=<folder>`
- `process-docs-check`: `pnpm nx run tools-process-docs:run --output-style=static --skip-nx-cache` A result from the Nx cache can omit the line and hide a new problem. It must print "process-docs: 0 problems". The target `tools:process-docs` runs the same check, but it hides that line. The source is in `packages/tools/process-docs`.
- `view-package`: `npm view <package>`

</actions>

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
