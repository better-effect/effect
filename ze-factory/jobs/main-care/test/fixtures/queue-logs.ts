export const HVQ_206_LOG: string = [
  '2026-12-26T12:43:26.4483919Z ##[group]✅ \u001b[2m> \u001b[22m\u001b[2mnx run\u001b[22m zf-session-check:test',
  '2026-12-26T12:43:26.4495435Z ',
  '2026-12-26T12:43:26.4534330Z \u001b[2m> \u001b[22mrstest run',
  '2026-12-26T12:43:26.5064316Z ##[endgroup]',
  '2026-12-26T12:43:41.0284221Z ##[group]❌ \u001b[2m> \u001b[22m\u001b[2mnx run\u001b[22m zf-heavy-queue:test',
  '2026-12-26T12:43:41.2688034Z             Running: test/stop-replay.spec.ts > replay of a stop with a full queue and of the next start: unit tests generated from this BDD description: Given the 186 short jobs that waited at a measured resume stop and the 510 short jobs of the 20 minutes after it, Whe',
  '2026-12-26T12:43:41.2958225Z   \u001b[31m✗\u001b[39m replay of a stop with a full queue and of the next start: unit tests generated from this BDD description: Given the 186 short jobs that waited at a measured resume stop and the 510 short jobs of the 20 minutes after it, When the next queue gets the places o',
  '2026-12-26T12:43:41.2984390Z \u001b[31m    test timed out in 180000ms (no expect assertions completed)\u001b[39m',
  '2026-12-26T12:43:41.3169528Z \u001b[41m\u001b[37m\u001b[1m FAIL \u001b[22m\u001b[39m\u001b[49m \u001b[90mtest/\u001b[39m\u001b[36mstop-replay.spec.ts\u001b[39m \u001b[2m>\u001b[22m replay of a stop with a full queue and of the next start: unit tests generated from this BDD description: Given the 186 short jobs that waited at a measured resume stop and the 510 short jobs of the 20 minutes after it, When the next queue gets the places of the stop, Then the median wait of the work that comes back falls by half or more, each job still starts, and the mean wait of all jobs grows by a fifth at most, because an order saves no work (HVQ-206) > [HVQ-206] the work that waited before the stop waits at most half as long after it (valid)',
  '2026-12-26T12:43:41.3187456Z \u001b[31m\u001b[1mError\u001b[22m\u001b[39m\u001b[31m: test timed out in 180000ms (no expect assertions completed)\u001b[39m',
  "2026-12-26T12:43:41.3318083Z   \u001b[90m11 |\u001b[39m describe('replay of a stop with a full queue and of the next start: unit tests generated from this BDD description: Given the 186 short jobs that waited at a measured resume stop and the 510 short jobs of the 20 minutes after it, When the next queue gets the places of the stop, Then the median wait of the work that comes back falls by half or more, each job still starts, and the mean wait of all jobs grows by a fifth at most, because an order saves no work (HVQ-206)', () => {",
  "2026-12-26T12:43:41.3365177Z \u001b[31m\u001b[1m>\u001b[22m\u001b[39m \u001b[90m12 |\u001b[39m   it('[HVQ-206] the work that waited before the stop waits at most half as long after it (valid)', async () => {",
  '2026-12-26T12:43:41.3604866Z \u001b[90m        at \u001b[90mtest/\u001b[90m\u001b[36mstop-replay.spec.ts\u001b[90m:12:5\u001b[39m',
  '2026-12-26T12:43:41.3763484Z \u001b[90m Test Files\u001b[39m \u001b[1m\u001b[31m1 failed\u001b[39m\u001b[22m\u001b[2m | \u001b[22m\u001b[1m\u001b[32m22 passed\u001b[39m\u001b[22m\u001b[90m (23)\u001b[39m',
  '2026-12-26T12:43:41.3978064Z ##[group]Error for GitHub Actions',
  '2026-12-26T12:43:41.4014675Z ',
  '2026-12-26T12:43:41.4290881Z ##[error]test timed out in 180000ms (no expect assertions completed)',
  '2026-12-26T12:43:41.4303922Z ',
  '2026-12-26T12:43:41.4306092Z ##[endgroup]',
  '2026-12-26T12:43:41.4333506Z ',
].join('\n');

export const RC_09_LOG: string = [
  '2026-12-24T10:34:50.3544444Z ##[group]❌ \u001b[2m> \u001b[22m\u001b[2mnx run\u001b[22m tools-repo-checks:test',
  '2026-12-24T10:34:50.3548232Z   \u001b[31m✗\u001b[39m [root-coverage][DL-135] every built rule is on at the repository root or in the off-at-root table > [RCV-08] the committed oxlint config is the rendered config and holds the group B and oxlint migrate names\u001b[90m (26ms)\u001b[39m',
  '2026-12-24T10:34:50.3550834Z   \u001b[31m✗\u001b[39m [lint-config] the repository lint config joins the rows with the repository scopes > [RC-09] the generated oxlint config is the checked-in .oxlintrc.json\u001b[90m (21ms)\u001b[39m',
  '2026-12-24T10:34:50.3619427Z \u001b[41m\u001b[37m\u001b[1m FAIL \u001b[22m\u001b[39m\u001b[49m \u001b[90mtest/lint-config/\u001b[39m\u001b[36mrepo-scopes.spec.ts\u001b[39m \u001b[2m>\u001b[22m [lint-config] the repository lint config joins the rows with the repository scopes > [RC-09] the generated oxlint config is the checked-in .oxlintrc.json',
  '2026-12-24T10:34:50.3621425Z \u001b[31m\u001b[1mAssertionError\u001b[22m\u001b[39m\u001b[31m: .oxlintrc.json line 119: pnpm run gen:lint-config: expected false to be true // Object.is equality\u001b[39m',
  '2026-12-24T10:34:50.3629179Z \u001b[41m\u001b[37m\u001b[1m FAIL \u001b[22m\u001b[39m\u001b[49m \u001b[90mtest/lint-config/\u001b[39m\u001b[36mroot-coverage.spec.ts\u001b[39m \u001b[2m>\u001b[22m [root-coverage][DL-135] every built rule is on at the repository root or in the off-at-root table > [RCV-08] the committed oxlint config is the rendered config and holds the group B and oxlint migrate names',
  '2026-12-24T10:34:50.3630993Z \u001b[31m\u001b[1mAssertionError\u001b[22m\u001b[39m\u001b[31m: pnpm run gen:lint-config: expected false to be true // Object.is equality\u001b[39m',
  '2026-12-24T10:34:50.3653670Z \u001b[90m Test Files\u001b[39m \u001b[1m\u001b[31m2 failed\u001b[39m\u001b[22m\u001b[2m | \u001b[22m\u001b[1m\u001b[32m57 passed\u001b[39m\u001b[22m\u001b[90m (59)\u001b[39m',
  '2026-12-24T10:34:50.3677201Z ##[error].oxlintrc.json line 119: pnpm run gen:lint-config: expected false to be true // Object.is equality',
  '2026-12-24T10:34:50.3688176Z ##[error]pnpm run gen:lint-config: expected false to be true // Object.is equality',
  '2026-12-24T10:34:50.3690923Z ##[endgroup]',
].join('\n');

export const CHANGED_LINT_LOG: string = [
  '2026-12-24T16:58:20.6739689Z ##[group]❌ \u001b[2m> \u001b[22m\u001b[2mnx run\u001b[22m tools:changed-lint',
  '2026-12-24T16:58:20.6741156Z ze-factory/adapters/host-node/src/detached-jobs.ts:73:7 @typescript-eslint/no-unsafe-return Unsafe return of a value of type error.',
  '2026-12-24T16:58:20.6741963Z ze-factory/adapters/host-node/src/detached-jobs.ts:73:14 @typescript-eslint/no-unsafe-call Unsafe call of a type that could not be resolved.',
  '2026-12-24T16:58:20.6743295Z ze-factory/adapters/host-node/src/detached-jobs.ts:254:9 @typescript-eslint/no-unsafe-assignment Unsafe assignment of an error typed value.',
  '2026-12-24T16:58:20.6744351Z ze-factory/adapters/host-node/src/detached-jobs.ts:254:14 @typescript-eslint/no-unsafe-call Unsafe call of a type that could not be resolved.',
  '2026-12-24T16:58:20.6745363Z ze-factory/adapters/host-node/src/detached-jobs.ts:264:31 @typescript-eslint/no-unsafe-assignment Unsafe assignment of an error typed value.',
  '2026-12-24T16:58:20.6746385Z ze-factory/adapters/host-node/src/detached-jobs.ts:264:38 @typescript-eslint/no-unsafe-call Unsafe call of a type that could not be resolved.',
  '2026-12-24T16:58:20.6747091Z changed-lint: 258 files, 6 findings',
  '2026-12-24T16:58:20.6749121Z ##[endgroup]',
].join('\n');

export const TYPECHECK_LOG: string = [
  '##[group]❌ > nx run zf-cli:typecheck',
  '> node node_modules/typescript-7/bin/tsc --build ze-factory/apps/cli --emitDeclarationOnly',
  'ze-factory/apps/cli/src/cli-config-known-table.ts:106:7 - error TS2741: Property \'prepareStepsApart\' is missing in type \'{ width: "value"; shortWidth: "value"; longGates: "value"; slowWaitMinutes: "value"; loadLimit: "value"; staggerSeconds: "value"; followWindowSeconds: "value"; prepareWidth: "value"; shortByCores: { ...; }; machineLoadPerCore: "value"; cpuTarget: { ...; }; backgroundAgeSeconds: "value"; keepPlacesMinutes: "value"; }\' but required in type \'KnownKeys<HeavyQueueConfig>\'.',
  '',
  '106       keys: {',
  '          ~~~~',
  '',
  "  ze-factory/contracts/model/out-tsc/lib/director-config.d.ts:62:14 - 'prepareStepsApart' is declared here.",
  '    62     readonly prepareStepsApart?: boolean;',
  '                    ~~~~~~~~~~~~~~~~~',
  '##[endgroup]',
].join('\n');

export const UPSTREAM_FETCH_LOG: string = [
  '2026-12-27T01:19:13.5687225Z ##[group]Run git clone --filter=blob:none https://github.com/Effect-TS/effect.git ai-plans/upstream/effect-src && git -C ai-plans/upstream/effect-src checkout 713030eef4e7151d84fde7cdd122917988b2bae9',
  '2026-12-27T01:19:13.5688212Z \u001b[36;1mgit clone --filter=blob:none https://github.com/Effect-TS/effect.git ai-plans/upstream/effect-src && git -C ai-plans/upstream/effect-src checkout 713030eef4e7151d84fde7cdd122917988b2bae9\u001b[0m',
  '2026-12-27T01:19:13.5717943Z shell: /usr/bin/bash --noprofile --norc -e -o pipefail {0}',
  '2026-12-27T01:19:13.5718326Z ##[endgroup]',
  "2026-12-27T01:19:13.5771847Z Cloning into 'ai-plans/upstream/effect-src'...",
  "2026-12-27T01:19:13.6419394Z fatal: unable to access 'https://github.com/Effect-TS/effect.git/': The requested URL returned error: 403",
  '2026-12-27T01:19:13.6440488Z ##[error]Process completed with exit code 128.',
].join('\n');
