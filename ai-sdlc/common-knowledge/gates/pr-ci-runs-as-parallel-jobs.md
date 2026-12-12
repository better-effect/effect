# PR CI runs as parallel jobs

, each on its own runner, and the repeated setup lives in the local action `.github/actions/setup/action.yml` (Node, pnpm, `pnpm install --frozen-lockfile`, the clean-room clone at the pin, `pnpm nx sync:check`, the lint plugin build, and a restored `.nx/cache`). The jobs are:

- **`static`:** `pnpm nx affected -t lint,typecheck,build,size,dist-scan,api-report --base=origin/main`
- **`unit`:** `pnpm nx affected -t test --exclude=cli,tools --base=origin/main`
- **`cli-test`:** `pnpm nx run cli:test`, only when `pnpm nx show projects --affected` lists `cli`
- **`cli-e2e`:** `pnpm nx run cli:e2e`, with the same guard
- **`tools-test`:** four shards, each `pnpm nx run-many -t <test-* targets> -p tools`; together `tools:test`, only when `nx show projects --affected` lists `tools`
- **`gates`:** the repository gates, `no-stubs`, `vocabulary`, `doc-samples` and `red-scope`, every time (`tools` has no Nx dependency on the packages)
- **`runtime-smoke`:** `pnpm nx run tools:runtime-smoke` on Bun and Deno
- **`ci`:** the job named `CI`, the check that branch protection requires. It needs every job above, runs `always()`, and fails unless each one finished with `success`

The local preflight below stays one `nx affected` command over all the targets. A new CI job is a new line in the jobs table and in `needs` of the `ci` job. Never rename the `ci` job: branch protection reads the name `CI`.

PR CI runs further repository gates (`.github/workflows/ci.yml`), and the merge queue runs the full check (`.github/workflows/merge-queue.yml`). A failure outside the affected set comes back there (`ai-sdlc/responsibilities/merge/return-a-pr-that-failed-to-merge.md`). The `no-stubs` line is GREEN's error-mode run before its handoff. The merge queue runs `STUBS=error pnpm check`.
