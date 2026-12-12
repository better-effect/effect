# Setup: the build tool

- The build tool is Nx, run through pnpm. Repository checks are Node scripts.

<actions>

- `build.run-target`: `pnpm nx <target> <project>`
- `build.run-package-binary`: `pnpm dlx <package>` Never `npx`.
- `build.install`: `pnpm install --frozen-lockfile --prefer-offline`
- `build.build-lint-plugin`: `pnpm nx run-many -t build -p lint`
- `build.test-project`: `pnpm nx test <project>`
- `build.test-one-file`: `pnpm nx test core -- test/op.spec.ts`
- `build.affected`: `pnpm nx affected -t lint,typecheck,test,e2e,build,size,dist-scan,api-report --base=origin/main`
- `build.repository-gates`: `pnpm nx run-many -t format-check,boundaries,clean-room,changed-lint,pr-size -p tools` The clean-room target must print "0 shared lines".
- `build.full-check`: `STUBS=error pnpm check`
- `build.no-stubs-check`: `STUBS=error pnpm nx run tools:no-stubs`
- `build.changed-lint`: `pnpm nx run tools:changed-lint`
- `build.red-scope-check`: `node --conditions=@better-effect/source tools/scripts/check-red-scope.ts <commit of the tests>`
- `build.frozen-tests-check`: `node --conditions=@better-effect/source tools/scripts/check-tests-frozen.ts <commit of the tests> --committed`
- `build.clean-room-check`: `pnpm nx run tools:clean-room`
- `build.clean-room-check-in-a-worktree`: `node packages/tools/clean-room/src/main.ts --upstream <main clone>/ai-plans/upstream/effect-src` The skip prints `warning: upstream not found at <path>; clean-room check skipped` and exits 0.
- `build.api-map`: `pnpm nx run tools:api-map`
- `build.render-rules-page`: `node tools/scripts/render-rules-page.ts --write`
- `build.set-cache-directory`: `export NX_CACHE_DIRECTORY="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.nx/cache"` Claude Code sets it through the `SessionStart` hook in `.claude/settings.json`. Codex, Gemini and a plain shell do not.
- `build.process-trace`: `pnpm nx run tools:process-trace --logs=<folder>`
- `build.process-docs-check`: `pnpm nx run tools-process-docs:run --output-style=static` It must print "process-docs: 0 problems". The target `tools:process-docs` runs the same check, but it hides that line. The source is in `packages/tools/process-docs`.
- `build.view-package`: `npm view <package>`

</actions>
