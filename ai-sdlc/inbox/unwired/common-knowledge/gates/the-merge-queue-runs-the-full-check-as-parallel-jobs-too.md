# The merge queue runs the full check as parallel jobs too

, each on its own runner with the same setup action. Nothing is `affected` there: every job runs on every project. The jobs are `verdict` (`pnpm nx run tools:queue-verdict`), `static` (`pnpm nx run-many -t lint,typecheck,build,size,dist-scan,api-report`), `unit` (`pnpm nx run-many -t test --exclude=cli,tools`), `cli-test` (`pnpm nx run cli:test`), `cli-e2e` (`pnpm nx run cli:e2e`), `tools-test` (`pnpm nx run tools:test`) and `gates` (every repository gate of `pnpm check` on `tools`, with `PR_SIZE_BASE` and `PR_SIZE_QUEUE_REF` from the merge group), and the job named `CI` that needs all of them, runs `always()` and fails unless each one finished with `success`. The union of their targets is the target list of `scripts.check` in `package.json` (`nx sync:check` runs in the setup action); `tools/scripts/test/merge-queue-workflow.spec.ts` fails when the two drift. A new gate in `pnpm check` is a new target in one of these jobs, and a new job is a new id in `needs` of the `ci` job.

The pre-push hook runs lint and typecheck of the affected projects. Tests run in CI. Never push with `--no-verify` or `HUSKY=0`.

Known load flakes when several preflights run on one machine: `cache:test` "very many waiters…" and `cli:test` "[upgrade] the real pipeline…". Re-run the single test alone before reporting a failure.
