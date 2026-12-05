# Exports and property names sweep (Q90, DL-170)

Owner decision Q90 / DL-170 (2 Dec 2026): one name per meaning, checked by a vocabulary file and a strict check, plus a background agent. This is the first full sweep that feeds the owner questions. **Nothing here is decided**: each group carries a proposal, and the owner answers one group at a time. The decided vocabulary is [`vocabulary.json`](vocabulary.json).

Scope: every exported name and every option, property and field name in the spec sources [`docs/architecture/specs/api-sources/*.d.ts`](../architecture/specs/api-sources/) (25 files; `*.examples.ts` and `*.typetest.ts` left out) and the public entries `packages/*/src/index.ts` (8 packages), followed into the declarations they export. Paths below are repository-relative; `api-sources/` stands for `docs/architecture/specs/api-sources/`. The spec sources are the Drive mirror: a hit there is fixed on Drive by the owner, a hit under `packages/` by a follow-up issue.

## Counts

| What | Count |
| --- | --: |
| Export sites (one per declaration; re-exports folded in) | 827 |
| … in the spec sources / in the packages | 466 / 361 |
| Distinct export names | 684 |
| Export references (every module that exports a name) | 963 |
| Option / property / field sites | 1683 |
| Distinct option / property / field names | 618 |
| String-literal values in exported types (kinds, tags, rule ids) | 637 |
| Groups found | 58 |
| … two names, one meaning | 26 |
| … one name, two meanings | 8 |
| … naming rule not met (DL-157 / DL-168 / Q73a / abbreviations / platform names / DL-138 / DL-149) | 7 |
| … decided, not yet applied (a banned name of `vocabulary.json` still present) | 17 |
| Groups that need the owner (fully or partly) | 40 |
| Sites touched by at least one group | 546 |
| Vocabulary entries seeded (`vocabulary.json`) | 122 |

## Groups, ordered by the number of sites they touch

"Sites" counts export, property and literal sites; "Exports" counts the export sites among them.

| # | Group | Kind | Sites | Exports | Needs the owner |
| --: | --- | --- | --: | --: | --- |
| 1 | [G-ABBR](#g-abbr) Abbreviations in exported and property names | naming rule not met | 112 | 56 | yes (the rule) |
| 2 | [G-DUR](#g-dur) Duration names that carry a unit (DL-168) | naming rule not met | 48 | 5 | partly: the `ms` field and platform-copied names |
| 3 | [G-ERRWORD](#g-errword) `Error` vs `Failure` in type names for an op's typed failures | two names, one meaning | 42 | 30 | yes |
| 4 | [G-DEFAULTS](#g-defaults) Named default constants: `X_DEFAULTS` vs `DEFAULT_X` vs bare `X_Y` | two names, one meaning | 32 | 32 | yes |
| 5 | [G-Q73A](#g-q73a) Error words: `reason`, `code`, `XxxFailure` (Q73a, Q79) | naming rule not met | 32 | 5 | partly: the word for free-text `reason`, `BenchError.code` |
| 6 | [G-HARNESS](#g-harness) `harness`: the AI coding CLI vs the benchmark harness; `agent` / `launcher` for the AI CLI | one name, two meanings | 29 | 15 | yes |
| 7 | [G-REPORT](#g-report) `Report` vs `Result` vs `Outcome` vs `Record` for what a command returns | two names, one meaning | 24 | 24 | yes |
| 8 | [G-ROUNDS](#g-rounds) Upper bound on repeated runs: `times`, `maxRounds`, `maxPasses`, `MAX_RERUNS` | two names, one meaning | 19 | 5 | yes |
| 9 | [G-ERRSUFFIX](#g-errsuffix) Our own error classes without the `Error` suffix | naming rule not met | 15 | 15 | yes |
| 10 | [G-WAITBOUND](#g-waitbound) Most time to wait for work to stop: `abandonAfter`, `…Deadline`, `exitTimeout`, `detachGrace` | two names, one meaning | 14 | 2 | yes |
| 11 | [G-DEPWORD](#g-depword) `deps` (ports) vs `Dep` / `dependencies` (npm packages) | one name, two meanings | 12 | 9 | yes |
| 12 | [G-FINDINGS](#g-findings) `findings` vs `problems` vs `violations` for check output lines | two names, one meaning | 12 | 4 | yes |
| 13 | [G-CLOCK](#g-clock) Time provider: `Clock` (core) vs `TimeSource` (stream) vs a second `Clock` (cli) | two names, one meaning | 11 | 5 | yes |
| 14 | [G-ERRORS](#g-errors) `errors`: declared failures of an op vs secondary outcomes of a result | one name, two meanings | 11 | 0 | yes |
| 15 | [G-FATE](#g-fate) `disposition` vs `fate` vs `outcome` vs `classification` for what happens to an Effect site | two names, one meaning | 10 | 7 | yes |
| 16 | [G-MIGRATE](#g-migrate) `migrate` vs `codemod` vs `migration` for the Effect rewrite | two names, one meaning | 9 | 9 | yes |
| 17 | [V-Q51](#v-q51) Decided by Q51, not yet applied: AiRateLimitError (not AiRateLimited); AiQuotaExhaustedError (not AiQuotaExceeded); AiAuthenticationError (not AiAuthFailed); AiContentPolicyError (not AiContentFiltered); AiInvalidRequestError (not AiInvalidRequest); AiInvalidOutputError (not AiInvalidOutput); AiUnknownError (not AiError); McpTimeoutError (not McpTimeout); DeadlockError (not Deadlock) | decided, not yet applied | 9 | 9 | no (decided) |
| 18 | [G-GATE](#g-gate) `gate`: the sync primitive (Q57) vs a benchmark threshold | one name, two meanings | 9 | 5 | yes |
| 19 | [G-AITYPES](#g-aitypes) AI option and result types still named after `generate` / `stream` | two names, one meaning | 8 | 8 | yes |
| 20 | [G-SEVERITY](#g-severity) `Severity` vs `RuleLevel` (and `level`) | two names, one meaning | 8 | 3 | yes |
| 21 | [G-BACKGROUND](#g-background) `background` vs `waitUntil` for detached work | two names, one meaning | 8 | 2 | yes |
| 22 | [G-IDLE](#g-idle) `idle` as a duration vs `idle` as "no tasks running"; `idleTtl` / `idleTimeout` | one name, two meanings | 8 | 2 | partly: idleTtl → idle and the stream name |
| 23 | [G-ONERROR](#g-onerror) `onError` vs `onDefect` for the unexpected-error reporter; `onFailure` | two names, one meaning | 7 | 1 | yes |
| 24 | [G-MEMOCLEAR](#g-memoclear) `clear` vs `invalidateAll` on a memo | two names, one meaning | 7 | 0 | yes |
| 25 | [G-ATTEMPT](#g-attempt) `AttemptEvent` (spec) vs `RetryInfo` (package) for the per-attempt record | two names, one meaning | 6 | 6 | yes |
| 26 | [G-DUPNAME](#g-dupname) One export name declared separately in unrelated modules | one name, two meanings | 6 | 6 | yes (mechanical unless the meanings differ) |
| 27 | [G-MAPTAP](#g-maptap) `map` / `tap` exported by both core and stream | one name, two meanings | 6 | 6 | yes (confirm) |
| 28 | [G-TRACETYPES](#g-tracetypes) `Traced…` option types after Q53 `withSpan` | two names, one meaning | 6 | 6 | yes |
| 29 | [G-TAG](#g-tag) `Tag` vs `name` for the error-name literal in type helpers | two names, one meaning | 6 | 5 | yes |
| 30 | [G-MAPPING](#g-mapping) `Mapping` vs `MappingEntry` vs `MappingRow` | two names, one meaning | 5 | 5 | yes |
| 31 | [G-RULEID](#g-ruleid) `RuleName` vs `RuleId` for a lint rule identifier | two names, one meaning | 5 | 5 | yes |
| 32 | [G-LEASE](#g-lease) `Lease`: core holder (dropped by DL-148) vs wire `Lease` and `lease(key)` (Q68) | one name, two meanings | 5 | 2 | partly: Lazy.lease |
| 33 | [V-DL-169](#v-dl-169) Decided by DL-169, not yet applied: retryOnError + retry() policy fields; default isTransient (not transient, TransientClass) | decided, not yet applied | 5 | 1 | no (decided) |
| 34 | [G-BATCH](#g-batch) `maxBatch` vs `batchSize` vs `agentBatchSize` | two names, one meaning | 5 | 0 | yes |
| 35 | [G-CHANGED](#g-changed) `changedFiles` vs `filesChanged` | two names, one meaning | 5 | 0 | yes (mechanical) |
| 36 | [G-TOOLTYPES](#g-tooltypes) `Options` vs `Config` and the old `opTool` word in tool type names | two names, one meaning | 4 | 4 | yes |
| 37 | [V-Q64](#v-q64) Decided by Q64, not yet applied: assertOk / assertFailure (not expectOk, expectFailure) | decided, not yet applied | 4 | 4 | no (decided) |
| 38 | [G-SPELLING](#g-spelling) British spellings in identifiers (DL-149: US spelling) | naming rule not met | 4 | 3 | no (DL-149 decided) |
| 39 | [G-SENDPUB](#g-sendpub) `send` vs `publish` for putting a message in | two names, one meaning | 4 | 0 | yes (confirm) |
| 40 | [G-SHORTNOUN](#g-shortnoun) Shortened nouns after Q63: `breaker` | two names, one meaning | 3 | 3 | yes |
| 41 | [V-DL-148](#v-dl-148) Decided by DL-148, not yet applied: none: resource() / pool.acquire() return the value, released when the op ends (not Lease, adopt) | decided, not yet applied | 3 | 1 | no (decided) |
| 42 | [G-SHORT](#g-short) Single-letter property names (DL-138) | naming rule not met | 3 | 0 | yes (scope of DL-138) |
| 43 | [G-GROUP](#g-group) `UNKNOWN_GROUP` vs `UNMAPPED_GROUP` | two names, one meaning | 2 | 2 | yes |
| 44 | [G-OVERFLOW](#g-overflow) `Overflow` vs `BufferOverflow` | two names, one meaning | 2 | 2 | yes |
| 45 | [G-SHADOW](#g-shadow) Exports that shadow a platform global or DOMException name | naming rule not met | 2 | 2 | per name (see list) |
| 46 | [V-Q59](#v-q59) Decided by Q59, not yet applied: RunOptions (not RunContext) | decided, not yet applied | 2 | 2 | no (decided) |
| 47 | [V-Q70](#v-q70) Decided by Q70, not yet applied: generateText (not generate); streamText (not stream) | decided, not yet applied | 2 | 2 | no (decided) |
| 48 | [V-Q72](#v-q72) Decided by Q72, not yet applied: toTool (not opTool); toMcpTool (not mcpTool) | decided, not yet applied | 2 | 2 | no (decided) |
| 49 | [V-Q68](#v-q68) Decided by Q68, not yet applied: leaseMap(...) / LeaseMap (not keyed); lease(key) (not get) | decided, not yet applied | 2 | 1 | no (decided) |
| 50 | [V-Q65](#v-q65) Decided by Q65, not yet applied: clock.setTime (not set) | decided, not yet applied | 2 | 0 | no (decided) |
| 51 | [V-Q66](#v-q66) Decided by Q66, not yet applied: whenEmpty (not idle) | decided, not yet applied | 2 | 0 | no (decided) |
| 52 | [V-Q53](#v-q53) Decided by Q53, not yet applied: withSpan (not traced) | decided, not yet applied | 1 | 1 | no (decided) |
| 53 | [V-Q60](#v-q60) Decided by Q60, not yet applied: map(fn, { concurrency }) (not mapOp) | decided, not yet applied | 1 | 1 | no (decided) |
| 54 | [V-Q63](#v-q63) Decided by Q63, not yet applied: rateLimiter / RateLimiter (not limiter) | decided, not yet applied | 1 | 1 | no (decided) |
| 55 | [V-Q69](#v-q69) Decided by Q69, not yet applied: KeyValueStore (not Kv) | decided, not yet applied | 1 | 1 | no (decided) |
| 56 | [V-Q71](#v-q71) Decided by Q71, not yet applied: McpUnsupportedError { capability } (not McpUnavailable) | decided, not yet applied | 1 | 1 | no (decided) |
| 57 | [V-Q76](#v-q76) Decided by Q76, not yet applied: SerializationError { code: '40001', cause } (not SerializationFailure) | decided, not yet applied | 1 | 1 | no (decided) |
| 58 | [V-DL-150](#v-dl-150) Decided by DL-150, not yet applied: no-raw-library-call (not no-raw-throwing-call) | decided, not yet applied | 1 | 0 | no (decided) |

## Group details

### G-ABBR

**1. Abbreviations in exported and property names** (naming rule not met; 112 sites, 56 exports)

- **Meaning:** G3 QG-14: "No abbreviations except `ms`"; Q74 left a general no-abbreviation rule undecided
- **Names:** `cwd` (7), `meta` (6), `db` (3), `err` (3), `ref` (3), `airlockDir` (2), `Err` (2), `gitSha` (2), `io` (2), `memoryKb` (2), `params` (2), `repo` (2), `reportDir` (2), `RuleMeta` (2), `RunArgs` (2), `AiAuthFailed` (1), `arch` (1), `cpuCount` (1), `cpuModel` (1), `ctx` (1), `cv` (1), `DbError` (1), `DbFailure` (1), `DbFailureFields` (1), `DbFailureJson` (1), `DbTimeout` (1), `DepSource` (1), `DetectEnv` (1), `dev` (1), `devMcp` (1), `dir` (1), `dirSource` (1), `DirSourceOptions` (1), `DrizzleDb` (1), `env` (1), `EnvRecord` (1), `envSource` (1), `EnvSourceOptions` (1), `exec` (1), `Exec` (1), `execPolishGit` (1), `ExecResult` (1), `ExitInfo` (1), `fs` (1), `Fs` (1), `headSha` (1), `heapAfterGc` (1), `Io` (1), `kv` (1), `Kv` (1), `LiftedArgs` (1), `MachineInfo` (1), `mad` (1), `no-conflicting-dep-names` (1), `nodeExec` (1), `nodeFs` (1), `nodeIo` (1), `NOISE_CV` (1), `p50` (1), `p95` (1), `p99` (1), `parseBenchArgs` (1), `parseCheckArgs` (1), `ParsedBenchArgs` (1), `ParsedCheckArgs` (1), `ParsedUpgradeArgs` (1), `parseTscOutput` (1), `parseUpgradeArgs` (1), `peakRss` (1), `PolicyInfo` (1), `ProjectInfo` (1), `props` (1), `repoConfigs` (1), `RepoLayout` (1), `REPORT_DIR` (1), `RetryFailureInfo` (1), `RetryInfo` (1), `RetryValueInfo` (1), `RunMainArgs` (1), `SdkGenerateOptions` (1), `toDbFailure` (1), `TransientDbFailure` (1), `TsDiagnostic` (1), `UseFn` (1), `wire: these factories read a missing dep, a dep of the wrong type, or the reserved key 'background'` (1)
- **Where:**
  - `cwd`: api-sources/codemod.d.ts:150 (InitOptions), api-sources/codemod.d.ts:195 (CheckOptions), packages/cli/src/codemod.ts:34 (CodemodOptions), packages/cli/src/polish.ts:78 (PolishOptions), packages/cli/src/ports.ts:36 (Io), packages/cli/src/types.ts:12 (ProjectInfo), packages/cli/src/upgrade.ts:70 (UpgradeOptions)
  - `meta`: api-sources/lint.d.ts:169 (RuleModule), api-sources/lint.d.ts:190 (BetterEffectLintPlugin), packages/lint/src/catalogue.ts:93 (FixMessagePlugin), packages/lint/src/presets.ts:52 (YagniPlugin), packages/lint/src/types.ts:165 (RuleModule), packages/lint/src/types.ts:190 (BetterEffectLintPlugin)
  - `db`: api-sources/adapter-drizzle.d.ts:66 (DrizzleDeps), api-sources/adapter-kysely.d.ts:58 (KyselyDeps), api-sources/adapter-kysely.d.ts:61 (AnyKyselyDeps)
  - `err`: api-sources/core.d.ts:99, packages/cli/src/ports.ts:35 (Io), packages/core/src/result.ts:21
  - `ref`: api-sources/codemod.d.ts:48 (Mapping), packages/cli/src/report.ts:41 (MappingRow), packages/cli/src/report.ts:76 (SiteRecord)
  - `airlockDir`: api-sources/codemod.d.ts:160 (InitOptions), api-sources/codemod.d.ts:183 (InitReport)
  - `Err`: api-sources/core.d.ts:58, packages/core/src/result.ts:5
  - `gitSha`: packages/cli/src/bench/types.ts:8 (Worktree), packages/cli/src/preflight.ts:28 (PreflightResult)
  - `io`: api-sources/schema.d.ts:217 (JsonSchemaOptions), packages/cli/src/bench/runtime.ts:60 (RuntimeSeries)
  - `memoryKb`: packages/cli/src/bench/typecheck.ts:13 (TypecheckStats), packages/cli/src/bench/typecheck.ts:25 (TypecheckSeries)
  - `params`: api-sources/adapter-fastify.d.ts:60 (InputSchemas), api-sources/adapter-hono.d.ts:79 (InputSchemas)
  - `repo`: packages/cli/src/polish.ts:32 (PolishRequest), packages/lint/src/presets.ts:33 (Borrowed)
  - `reportDir`: packages/cli/src/polish.ts:81 (PolishOptions), packages/cli/src/upgrade.ts:82 (UpgradeOptions)
  - `RuleMeta`: api-sources/lint.d.ts:69, packages/lint/src/types.ts:94
  - `RunArgs`: api-sources/core.d.ts:311, packages/core/src/types.ts:65
  - `AiAuthFailed`: api-sources/adapter-ai.d.ts:108
  - `arch`: packages/cli/src/harness.ts:57 (MachineInfo)
  - `cpuCount`: packages/cli/src/harness.ts:59 (MachineInfo)
  - `cpuModel`: packages/cli/src/harness.ts:58 (MachineInfo)
  - `ctx`: api-sources/adapter-workers.d.ts:91 (WorkerInvocation)
  - `cv`: packages/cli/src/bench/stats.ts:11 (Series)
  - `DbError`: api-sources/adapter-sql-common.d.ts:146
  - `DbFailure`: api-sources/adapter-sql-common.d.ts:155
  - `DbFailureFields`: api-sources/adapter-sql-common.d.ts:30
  - `DbFailureJson`: api-sources/adapter-sql-common.d.ts:62
  - `DbTimeout`: api-sources/adapter-sql-common.d.ts:111
  - `DepSource`: packages/cli/src/deps.ts:28
  - `DetectEnv`: packages/cli/src/polish/launchers.ts:19
  - `dev`: packages/cli/src/report.ts:103 (DependencyRecord)
  - `devMcp`: api-sources/codemod.d.ts:154 (InitOptions)
  - `dir`: packages/cli/src/deps.ts:32 (DepSource)
  - `dirSource`: api-sources/config.d.ts:103
  - `DirSourceOptions`: api-sources/config.d.ts:90
  - `DrizzleDb`: api-sources/adapter-drizzle.d.ts:60
  - `env`: api-sources/adapter-workers.d.ts:89 (WorkerInvocation)
  - `EnvRecord`: api-sources/config.d.ts:53
  - `envSource`: api-sources/config.d.ts:87
  - `EnvSourceOptions`: api-sources/config.d.ts:59
  - `exec`: packages/cli/src/ports.ts:37 (Io)
  - `Exec`: packages/cli/src/ports.ts:8
  - `execPolishGit`: packages/cli/src/polish.ts:228
  - `ExecResult`: packages/cli/src/ports.ts:2
  - `ExitInfo`: api-sources/adapter-node.d.ts:66
  - `fs`: packages/cli/src/ports.ts:38 (Io)
  - `Fs`: packages/cli/src/ports.ts:12
  - `headSha`: packages/cli/src/ports.ts:26 (Git)
  - `heapAfterGc`: packages/cli/src/bench/runtime.ts:63 (RuntimeSeries)
  - `Io`: packages/cli/src/ports.ts:33
  - `kv`: api-sources/cache.d.ts:72 (MemoStore)
  - `Kv`: api-sources/cache.d.ts:30
  - `LiftedArgs`: api-sources/adapter-orpc.d.ts:166
  - `MachineInfo`: packages/cli/src/harness.ts:53
  - `mad`: packages/cli/src/bench/stats.ts:9 (Series)
  - `no-conflicting-dep-names`: api-sources/lint.d.ts:157 (RuleOptions)
  - `nodeExec`: packages/cli/src/node-ports.ts:15
  - `nodeFs`: packages/cli/src/node-ports.ts:25
  - `nodeIo`: packages/cli/src/node-ports.ts:49
  - `NOISE_CV`: packages/cli/src/bench/stats.ts:18
  - `p50`: packages/cli/src/bench/runtime.ts:60 (RuntimeSeries)
  - `p95`: packages/cli/src/bench/stats.ts:7 (Series)
  - `p99`: packages/cli/src/bench/runtime.ts:60 (RuntimeSeries)
  - `parseBenchArgs`: packages/cli/src/bench-command.ts:61
  - `parseCheckArgs`: packages/cli/src/check.ts:191
  - `ParsedBenchArgs`: packages/cli/src/bench-command.ts:21
  - `ParsedCheckArgs`: packages/cli/src/check.ts:43
  - `ParsedUpgradeArgs`: packages/cli/src/upgrade.ts:100
  - `parseTscOutput`: packages/cli/src/repair.ts:29
  - `parseUpgradeArgs`: packages/cli/src/upgrade/args.ts:144
  - `peakRss`: packages/cli/src/bench/runtime.ts:63 (RuntimeSeries)
  - `PolicyInfo`: api-sources/schedule.d.ts:45
  - `ProjectInfo`: packages/cli/src/types.ts:10
  - `props`: api-sources/adapter-workers.d.ts:54 (WorkersExecutionContext)
  - `repoConfigs`: packages/lint/src/presets.ts:289
  - `RepoLayout`: api-sources/codemod.d.ts:136
  - `REPORT_DIR`: packages/cli/src/report.ts:27
  - `RetryFailureInfo`: packages/schedule/src/retry.ts:17
  - `RetryInfo`: packages/schedule/src/retry.ts:32
  - `RetryValueInfo`: packages/schedule/src/retry.ts:25
  - `RunMainArgs`: api-sources/adapter-node.d.ts:129
  - `SdkGenerateOptions`: api-sources/adapter-ai.d.ts:216
  - `toDbFailure`: api-sources/adapter-sql-common.d.ts:183
  - `TransientDbFailure`: api-sources/adapter-sql-common.d.ts:165
  - `TsDiagnostic`: packages/cli/src/types.ts:97
  - `UseFn`: api-sources/stream.d.ts:43
  - `wire: these factories read a missing dep, a dep of the wrong type, or the reserved key 'background'`: api-sources/wire.d.ts:211 (WireInputError)
- **Proposed:** Tokens found: `db` (database, 11; precedent: Drizzle / Kysely `db`), `args` (arguments, 10; precedent: process.argv / JS rest args), `dir` (directory, 8; precedent: Node os.tmpdir(), fs.mkdir), `meta` (metadata, 8; precedent: ESLint rule meta), `info` (information, 7; no platform precedent), `cwd` (current working directory, 7; precedent: Node process.cwd()), `env` (environment, 5; precedent: process.env), `err` (error, 5; precedent: Q58 err()), `exec` (execute, 5; precedent: child_process.exec), `repo` (repository, 4; no platform precedent), `io` (input/output, 4; precedent: Rust std::io), `fs` (file system, 3; precedent: node:fs), `dep` (dependency, 3; no platform precedent), `ref` (reference, 3; precedent: git ref), `sha` (commit hash, 3; precedent: git), `kv` (key-value, 2; no platform precedent), `cv` (coefficient of variation, 2; no platform precedent), `params` (parameters, 2; no platform precedent), `dev` (development, 2; no platform precedent), `kb` (kilobytes, 2; no platform precedent), `cpu` (processor, 2; precedent: os.cpus()), `auth` (authentication, 1; no platform precedent), `sdk` (software development kit, 1; no platform precedent), `fn` (function, 1; no platform precedent), `tsc` (TypeScript compiler, 1; precedent: tsc binary), `ts` (TypeScript, 1; no platform precedent), `ctx` (context, 1; precedent: Workers fetch(request, env, ctx)), `props` (properties, 1; precedent: Workers ctx.props), `p95` (95th percentile, 1; precedent: stats), `mad` (median absolute deviation, 1; no platform precedent), `p50` (median, 1; precedent: stats), `p99` (99th percentile, 1; precedent: stats), `gc` (garbage collection, 1; precedent: V8 --expose-gc), `rss` (resident set size, 1; precedent: process.memoryUsage().rss), `arch` (architecture, 1; precedent: os.arch()). Proposal: decide the rule first (QG-14 strict, or "abbreviation allowed when the platform uses it"), then spell out the rest (`DepSource` → `DependencySource`, `DbTimeout` → `DatabaseTimeout` or Q51's name, `Kv` → `KeyValueStore` already decided by Q69).
- **Rule:** G3 QG-14, Q74 (rule left open), DL-157
- **Needs the owner:** yes (the rule)

### G-DUR

**2. Duration names that carry a unit (DL-168)** (naming rule not met; 48 sites, 5 exports)

- **Meaning:** Duration options, fields and constants must be unit-free, values in milliseconds
- **Names:** `retryAfterMs` (7), `durationMs` (5), `ms` (5), `deadlineMarginMs` (2), `DEFAULT_RELEASE_DEADLINE_MS` (2), `delaySeconds` (2), `exitTimeoutMs` (2), `minMs` (2), `openMs` (2), `windowMs` (2), `AIRLOCK_RETRY_BASE_MS` (1), `AIRLOCK_RETRY_MAX_DELAY_MS` (1), `backgroundDeadlineMs` (1), `checkTimeMs` (1), `detachGraceMs` (1), `elapsedMs` (1), `getRemainingTimeInMillis` (1), `keyedIdleTtlMs` (1), `latenciesMs` (1), `latencyMs` (1), `lazyIdleTtlMs` (1), `leaseDrainDeadlineMs` (1), `nowMs` (1), `retryDelaySeconds` (1), `totalTimeMs` (1), `ttlMs` (1), `UPSTREAM_LATENCY_MS` (1)
- **Where:**
  - `retryAfterMs`: api-sources/adapter-ai.d.ts:92 (AiRateLimited), api-sources/adapter-ai.d.ts:94 (AiRateLimited), api-sources/adapter-ai.d.ts:96 (AiRateLimited), api-sources/schedule.d.ts:349 (CircuitOpen), api-sources/schedule.d.ts:352 (CircuitOpen), api-sources/schedule.d.ts:388 (RateLimitExceeded), api-sources/schedule.d.ts:391 (RateLimitExceeded)
  - `durationMs`: api-sources/schedule.d.ts:115 (AttemptEvent), api-sources/schedule.d.ts:116 (AttemptEvent), api-sources/schedule.d.ts:117 (AttemptEvent), api-sources/schedule.d.ts:118 (AttemptEvent), packages/cli/src/bench/tests.ts:19 (TestCase)
  - `ms`: api-sources/core.d.ts:514 (TimeoutError), api-sources/core.d.ts:516 (TimeoutError), api-sources/core.d.ts:707 (AbandonedWork), api-sources/core.d.ts:710 (AbandonedWork), packages/core/src/named-error.ts:62 (TimeoutLimitError)
  - `deadlineMarginMs`: api-sources/adapter-lambda.d.ts:41 (LAMBDA_DEFAULTS), api-sources/adapter-lambda.d.ts:94 (LambdaOptions)
  - `DEFAULT_RELEASE_DEADLINE_MS`: api-sources/core.d.ts:939, packages/core/src/resource.ts:10
  - `delaySeconds`: api-sources/adapter-workers.d.ts:70 (WorkersQueueMessage), api-sources/adapter-workers.d.ts:78 (WorkersMessageBatch)
  - `exitTimeoutMs`: api-sources/adapter-node.d.ts:49 (RUN_MAIN_DEFAULTS), api-sources/adapter-node.d.ts:123 (RunMainOptions)
  - `minMs`: api-sources/lint.d.ts:113 (RuleOptions), packages/lint/src/types.ts:117 (RuleOptions)
  - `openMs`: api-sources/schedule.d.ts:331 (BREAKER_DEFAULTS), api-sources/schedule.d.ts:339 (BreakerOptions)
  - `windowMs`: api-sources/cache.d.ts:192 (BatchOptions), api-sources/schedule.d.ts:369 (LimiterOptions)
  - `AIRLOCK_RETRY_BASE_MS`: api-sources/core.d.ts:354
  - `AIRLOCK_RETRY_MAX_DELAY_MS`: api-sources/core.d.ts:358
  - `backgroundDeadlineMs`: api-sources/wire.d.ts:48 (WIRE_DEFAULTS)
  - `checkTimeMs`: packages/cli/src/bench/typecheck.ts:15 (TypecheckStats)
  - `detachGraceMs`: packages/core/src/types.ts:21 (RunContext)
  - `elapsedMs`: packages/cli/src/bench/driver.ts:27 (DriveResult)
  - `getRemainingTimeInMillis`: api-sources/adapter-lambda.d.ts:52 (LambdaContext)
  - `keyedIdleTtlMs`: api-sources/wire.d.ts:51 (WIRE_DEFAULTS)
  - `latenciesMs`: packages/cli/src/bench/driver.ts:25 (DriveResult)
  - `latencyMs`: packages/cli/src/bench/runtime.ts:38 (RuntimeOptions)
  - `lazyIdleTtlMs`: api-sources/wire.d.ts:52 (WIRE_DEFAULTS)
  - `leaseDrainDeadlineMs`: api-sources/wire.d.ts:49 (WIRE_DEFAULTS)
  - `nowMs`: packages/cli/src/ports.ts:30 (Clock)
  - `retryDelaySeconds`: api-sources/adapter-workers.d.ts:109 (QueueHandlerOptions)
  - `totalTimeMs`: packages/cli/src/bench/typecheck.ts:17 (TypecheckStats)
  - `ttlMs`: api-sources/schedule.d.ts:323 (StateStore)
  - `UPSTREAM_LATENCY_MS`: packages/cli/src/bench/fakes-http.ts:11
- **Proposed:** Drop the unit: `timeoutMs` → `timeout`, `retryAfterMs` → `retryAfter`, `AIRLOCK_RETRY_BASE_MS` → `AIRLOCK_RETRY_BASE`, `DEFAULT_RELEASE_DEADLINE_MS` → `DEFAULT_RELEASE_DEADLINE` (DL-168; follow-up #738). Two parts need the owner: (1) the field `ms` of `TimeoutLimitError` / `TimeoutError` (5 sites; DL-144 names it `{ ms }`, DL-168 says no unit; proposal `timeout`); (2) names copied from platform types (`getRemainingTimeInMillis`, `delaySeconds`, `retryDelaySeconds`: AWS Lambda and Cloudflare Queues), where DL-157 says the platform name first and DL-168 says no exceptions. Time points such as `nowMs` and measurements such as `latencyMs` in the bench records are listed too.
- **Rule:** DL-168 (Q88), PC-108; DL-144 and DL-157 for the two owner parts
- **Needs the owner:** partly: the `ms` field and platform-copied names

### G-ERRWORD

**3. `Error` vs `Failure` in type names for an op's typed failures** (two names, one meaning; 42 sites, 30 exports)

- **Meaning:** Types and options that name the expected (typed) failures of an op, a factory or a route
- **Names:** `failures` (8), `errors` (4), `ErrorOf` (2), `FailureEntry` (2), `Failures` (2), `ReturnedError` (2), `SpecErrors` (2), `WithInputFailure` (2), `AiFailureBase` (1), `BuildError` (1), `ClientFailures` (1), `CodeOfError` (1), `DataOfError` (1), `DbFailureFields` (1), `DbFailureJson` (1), `FactoryError` (1), `FactoryFailure` (1), `FailureClass` (1), `FailuresOption` (1), `FailureTexts` (1), `MappedFailure` (1), `McpFailureBase` (1), `ProcedureFailureEntry` (1), `ProcedureFailures` (1), `ToolFailureOutput` (1), `WireErrors` (1)
- **Where:**
  - `failures`: api-sources/adapter-ai.d.ts:354 (FailuresOption), api-sources/adapter-ai.d.ts:355 (FailuresOption), api-sources/adapter-fastify.d.ts:77 (RouteOptions), api-sources/adapter-hono.d.ts:110 (RouteOptions), api-sources/adapter-orpc.d.ts:72 (OpHandlerOptions), api-sources/adapter-orpc.d.ts:175 (ClientOpsOptions), api-sources/adapter-orpc.d.ts:197 (clientOps), packages/cli/src/bench/driver.ts:21 (DriveResult)
  - `errors`: api-sources/core.d.ts:201 (OpSpec), api-sources/core.d.ts:206 (SpecErrors), packages/core/src/types.ts:34 (OpSpec), packages/core/src/types.ts:37 (SpecErrors)
  - `ErrorOf`: api-sources/core.d.ts:194, packages/core/src/types.ts:30
  - `FailureEntry`: api-sources/adapter-fastify.d.ts:42, api-sources/adapter-hono.d.ts:48
  - `Failures`: api-sources/adapter-fastify.d.ts:45, api-sources/adapter-hono.d.ts:56
  - `ReturnedError`: api-sources/core.d.ts:538, packages/core/src/types.ts:71
  - `SpecErrors`: api-sources/core.d.ts:206, packages/core/src/types.ts:37
  - `WithInputFailure`: api-sources/adapter-fastify.d.ts:71, api-sources/adapter-hono.d.ts:97
  - `AiFailureBase`: api-sources/adapter-ai.d.ts:86
  - `BuildError`: api-sources/wire.d.ts:116
  - `ClientFailures`: api-sources/adapter-orpc.d.ts:151
  - `CodeOfError`: api-sources/adapter-orpc.d.ts:131
  - `DataOfError`: api-sources/adapter-orpc.d.ts:134
  - `DbFailureFields`: api-sources/adapter-sql-common.d.ts:30
  - `DbFailureJson`: api-sources/adapter-sql-common.d.ts:62
  - `FactoryError`: api-sources/wire.d.ts:105
  - `FactoryFailure`: api-sources/schedule.d.ts:283
  - `FailureClass`: api-sources/core.d.ts:337
  - `FailuresOption`: api-sources/adapter-ai.d.ts:353
  - `FailureTexts`: api-sources/adapter-ai.d.ts:344
  - `MappedFailure`: api-sources/adapter-orpc.d.ts:156
  - `McpFailureBase`: api-sources/adapter-ai.mcp.d.ts:33
  - `ProcedureFailureEntry`: api-sources/adapter-orpc.d.ts:58
  - `ProcedureFailures`: api-sources/adapter-orpc.d.ts:63
  - `ToolFailureOutput`: api-sources/adapter-ai.d.ts:364
  - `WireErrors`: packages/wire/src/wire.ts:38
- **Proposed:** One word for "expected failure" in type names. Q73a gives `failure` that meaning and keeps `XxxFailure` for unions of error classes, so the type helpers would read `FailureOf`, `ReturnedFailure`, `SpecFailures`, `FactoryFailures`, `WireFailures`; option fields stay `failures`. The alternative is to keep Effect's `Error` word for type helpers (Effect `Effect.Error<T>`, DL-157 rule 2) and use `Failure` only for unions.
- **Rule:** Q73a (failure = expected error; XxxFailure = union), DL-157, DL-170
- **Needs the owner:** yes

### G-DEFAULTS

**4. Named default constants: `X_DEFAULTS` vs `DEFAULT_X` vs bare `X_Y`** (two names, one meaning; 32 sites, 32 exports)

- **Meaning:** Every default is a named exported constant (CC-15)
- **Names:** `CHECK_DEFAULTS` (2), `DEFAULT_RELEASE_DEADLINE_MS` (2), `WIRE_DEFAULTS` (2), `AIRLOCK_RETRY_BASE_MS` (1), `AIRLOCK_RETRY_FACTOR` (1), `AIRLOCK_RETRY_MAX_DELAY_MS` (1), `AIRLOCK_RETRY_TIMES` (1), `BREAKER_DEFAULTS` (1), `BROTLI_QUALITY` (1), `DEFAULT_FAKE_CLOCK_START` (1), `DEFAULT_HARNESS_RUNS` (1), `DEFAULT_MAP_CONCURRENCY` (1), `DEFAULT_MAX_LINE_LENGTH` (1), `DEFAULT_MAX_PASSES` (1), `DEFAULT_MEMO_CAPACITY` (1), `DEFAULT_MEMO_KEY` (1), `DEFAULT_SHARE_IN_FLIGHT` (1), `DEFAULT_STAGES` (1), `GATE_LIMITS` (1), `GZIP_LEVEL` (1), `LAMBDA_DEFAULTS` (1), `MAX_REPAIR_ROUNDS` (1), `MAX_RERUNS` (1), `MIGRATION_DEFAULTS` (1), `NOISE_CV` (1), `RUN_MAIN_DEFAULTS` (1), `RUNTIME_DEFAULTS` (1), `UPSTREAM_LATENCY_MS` (1), `WORKER_DEFAULTS` (1)
- **Where:**
  - `CHECK_DEFAULTS`: api-sources/lint.d.ts:99, packages/lint/src/check-defaults.ts:11
  - `DEFAULT_RELEASE_DEADLINE_MS`: api-sources/core.d.ts:939, packages/core/src/resource.ts:10
  - `WIRE_DEFAULTS`: api-sources/wire.d.ts:46, packages/wire/src/wire.ts:65
  - `AIRLOCK_RETRY_BASE_MS`: api-sources/core.d.ts:354
  - `AIRLOCK_RETRY_FACTOR`: api-sources/core.d.ts:356
  - `AIRLOCK_RETRY_MAX_DELAY_MS`: api-sources/core.d.ts:358
  - `AIRLOCK_RETRY_TIMES`: api-sources/core.d.ts:352
  - `BREAKER_DEFAULTS`: api-sources/schedule.d.ts:327
  - `BROTLI_QUALITY`: packages/cli/src/bench/bundle.ts:33
  - `DEFAULT_FAKE_CLOCK_START`: packages/test/src/fake-clock.ts:6
  - `DEFAULT_HARNESS_RUNS`: packages/cli/src/harness.ts:31
  - `DEFAULT_MAP_CONCURRENCY`: api-sources/stream.d.ts:69
  - `DEFAULT_MAX_LINE_LENGTH`: api-sources/stream.d.ts:75
  - `DEFAULT_MAX_PASSES`: packages/cli/src/codemod.ts:24
  - `DEFAULT_MEMO_CAPACITY`: packages/cache/src/memo.ts:9
  - `DEFAULT_MEMO_KEY`: packages/cache/src/memo.ts:15
  - `DEFAULT_SHARE_IN_FLIGHT`: packages/cache/src/memo.ts:12
  - `DEFAULT_STAGES`: packages/cli/src/upgrade.ts:44
  - `GATE_LIMITS`: packages/cli/src/harness.ts:15
  - `GZIP_LEVEL`: packages/cli/src/bench/bundle.ts:30
  - `LAMBDA_DEFAULTS`: api-sources/adapter-lambda.d.ts:40
  - `MAX_REPAIR_ROUNDS`: packages/cli/src/repair.ts:10
  - `MAX_RERUNS`: packages/cli/src/bench/stats.ts:21
  - `MIGRATION_DEFAULTS`: packages/cli/src/polish.ts:22
  - `NOISE_CV`: packages/cli/src/bench/stats.ts:18
  - `RUN_MAIN_DEFAULTS`: api-sources/adapter-node.d.ts:47
  - `RUNTIME_DEFAULTS`: packages/cli/src/bench/runtime.ts:42
  - `UPSTREAM_LATENCY_MS`: packages/cli/src/bench/fakes-http.ts:11
  - `WORKER_DEFAULTS`: api-sources/adapter-workers.d.ts:41
- **Proposed:** One pattern. Q88 uses both forms (`DEFAULT_DETACH_GRACE`, `AIRLOCK_RETRY_BASE`). Proposal: `DEFAULT_X` for a single value and `X_DEFAULTS` for an object of one function's defaults; a bare `X_Y` only for a limit that is not a default.
- **Rule:** CC-15, DL-170, Q88
- **Needs the owner:** yes

### G-Q73A

**5. Error words: `reason`, `code`, `XxxFailure` (Q73a, Q79)** (naming rule not met; 32 sites, 5 exports)

- **Meaning:** `reason` only for abort / rejection / close reasons; `code` a raw outside identifier, optional (Q79); `XxxFailure` only for unions of error classes
- **Names:** `code` (19), `reason` (8), `WithInputFailure` (2), `FactoryFailure` (1), `MappedFailure` (1), `SerializationFailure` (1)
- **Where:**
  - `code`: api-sources/adapter-ai.mcp.d.ts:44 (McpUnavailable), api-sources/adapter-ai.mcp.d.ts:46 (McpUnavailable), api-sources/adapter-ai.mcp.d.ts:48 (McpUnavailable), api-sources/adapter-ai.mcp.d.ts:69 (McpProtocolError), api-sources/adapter-ai.mcp.d.ts:71 (McpProtocolError), api-sources/adapter-ai.mcp.d.ts:75 (McpProtocolError), api-sources/adapter-node.d.ts:82 (ExitContext), api-sources/adapter-sql-common.d.ts:45 (DbFailureFields), api-sources/adapter-sql-common.d.ts:65 (DbFailureJson), api-sources/adapter-sql-common.d.ts:80 (ConnectionFailed), api-sources/adapter-sql-common.d.ts:91 (Deadlock), api-sources/adapter-sql-common.d.ts:102 (SerializationFailure), api-sources/adapter-sql-common.d.ts:117 (DbTimeout), api-sources/adapter-sql-common.d.ts:126 (UniqueViolation), api-sources/adapter-sql-common.d.ts:136 (ConstraintViolation), api-sources/adapter-sql-common.d.ts:150 (DbError), packages/cli/src/bench/types.ts:16 (BenchError), packages/cli/src/ports.ts:3 (ExecResult), packages/cli/src/types.ts:101 (TsDiagnostic)
  - `reason`: api-sources/core.d.ts:93 (Result), api-sources/schedule.d.ts:118 (AttemptEvent), packages/cli/src/compose.ts:40 (ComposeFallback), packages/cli/src/polish.ts:113 (TestRewrite), packages/cli/src/report.ts:60 (SiteInput), packages/cli/src/report.ts:84 (SiteRecord), packages/cli/src/types.ts:77 (ToolingChange), packages/core/src/result.ts:15 (Result)
  - `WithInputFailure`: api-sources/adapter-fastify.d.ts:71, api-sources/adapter-hono.d.ts:97
  - `FactoryFailure`: api-sources/schedule.d.ts:283
  - `MappedFailure`: api-sources/adapter-orpc.d.ts:156
  - `SerializationFailure`: api-sources/adapter-sql-common.d.ts:96
- **Proposed:** (1) `reason`: 8 sites; the `aborted` outcome of `Result` and `AttemptEvent` comply (abort reason); 5 cli record fields use `reason` for a free-text explanation (`ComposeFallback.reason`, `ToolingChange.reason`, `SiteRecord.reason`, `TestRewrite.reason`, `SiteInput.reason`), which Q73a reserves; proposal `note` or `why` (owner picks the word). (2) `code`: 19 sites, 10 required. `BenchError.code` holds our own category (`runner/unknown`), which Q73a calls `kind`; process exit codes (`ExitContext.code`, `ExecResult.code`), TypeScript diagnostic codes, JSON-RPC and SQL driver codes are outside identifiers and comply; Q79 asks for `code?` where the source may give none (check the SQL classes' required `code`). (3) `XxxFailure` that is not a union of error classes: `SerializationFailure`, `WithInputFailure`, `WithInputFailure`, `MappedFailure`, `FactoryFailure`; `SerializationFailure` is decided (Q76); the type-level helpers go with group G-ERRWORD.
- **Rule:** Q73a, Q79, Q76
- **Needs the owner:** partly: the word for free-text `reason`, `BenchError.code`

### G-HARNESS

**6. `harness`: the AI coding CLI vs the benchmark harness; `agent` / `launcher` for the AI CLI** (one name, two meanings; 29 sites, 15 exports)

- **Meaning:** The AI coding CLI that check --fix and the polish loop drive (DL-165 calls these "agent CLIs", `--agent=claude`), and separately the benchmark measuring harness
- **Names:** `harness` (12), `agent` (2), `HarnessName` (2), `DEFAULT_HARNESS_RUNS` (1), `detectHarness` (1), `HARNESS_ORDER` (1), `HARNESS_PROGRAM` (1), `HarnessChoice` (1), `HarnessMeasures` (1), `HarnessOptions` (1), `HarnessResult` (1), `launcherFor` (1), `PolishHarness` (1), `resolveHarness` (1), `runHarness` (1), `RunnerName` (1)
- **Where:**
  - `harness`: api-sources/codemod.d.ts:152 (InitOptions), api-sources/codemod.d.ts:232 (PolishOptions), api-sources/codemod.d.ts:266 (UpgradeReport), packages/cli/src/polish.ts:69 (PolishDeps), packages/cli/src/polish.ts:79 (PolishOptions), packages/cli/src/polish.ts:94 (PolishResult), packages/cli/src/polish/launchers.ts:23 (HarnessChoice), packages/cli/src/report.ts:165 (MigrationReport), packages/cli/src/report.ts:201 (ReportParts), packages/cli/src/upgrade.ts:38 (UpgradeStages), packages/cli/src/upgrade.ts:61 (UpgradePolish), packages/cli/src/upgrade.ts:120 (UpgradeRecord)
  - `agent`: api-sources/codemod.d.ts:197 (CheckOptions), packages/cli/src/check.ts:25 (CheckOptions)
  - `HarnessName`: api-sources/codemod.d.ts:145, packages/cli/src/polish.ts:27
  - `DEFAULT_HARNESS_RUNS`: packages/cli/src/harness.ts:31
  - `detectHarness`: packages/cli/src/polish/launchers.ts:85
  - `HARNESS_ORDER`: packages/cli/src/polish/launchers.ts:8
  - `HARNESS_PROGRAM`: packages/cli/src/polish/launchers.ts:11
  - `HarnessChoice`: packages/cli/src/polish/launchers.ts:22
  - `HarnessMeasures`: packages/cli/src/harness.ts:34
  - `HarnessOptions`: packages/cli/src/harness.ts:43
  - `HarnessResult`: packages/cli/src/harness.ts:81
  - `launcherFor`: packages/cli/src/polish/launchers.ts:56
  - `PolishHarness`: packages/cli/src/polish.ts:37
  - `resolveHarness`: packages/cli/src/polish/launchers.ts:96
  - `runHarness`: packages/cli/src/harness.ts:266
  - `RunnerName`: packages/cli/src/bench/tests-read.ts:5
- **Proposed:** `agent` for the AI coding CLI (DL-165 wording: `--agent=claude|codex`, "agent CLIs"), so `AgentName`, `detectAgent`, `resolveAgent`; keep `harness` only for the benchmark harness (`runHarness`). `CheckOptions.agent: boolean` is the old on/off flag DL-165 renamed to `format: 'agent'`.
- **Rule:** DL-165, DL-170
- **Needs the owner:** yes

### G-REPORT

**7. `Report` vs `Result` vs `Outcome` vs `Record` for what a command returns** (two names, one meaning; 24 sites, 24 exports)

- **Meaning:** The plain record a CLI command or step returns or writes
- **Names:** `CheckCommandOutcome` (1), `CheckReport` (1), `CheckResult` (1), `CodemodResult` (1), `ComposeResult` (1), `DependencyOutcome` (1), `DependencyRecord` (1), `DriveResult` (1), `EjectReport` (1), `ExecResult` (1), `FenceReport` (1), `FileRecord` (1), `FileReport` (1), `HarnessResult` (1), `InitReport` (1), `MigrateReport` (1), `MigrationReport` (1), `PolishOutcome` (1), `PolishResult` (1), `PreflightResult` (1), `RepairResult` (1), `SiteRecord` (1), `UpgradeRecord` (1), `UpgradeReport` (1)
- **Where:**
  - `CheckCommandOutcome`: packages/cli/src/check.ts:48
  - `CheckReport`: api-sources/codemod.d.ts:215
  - `CheckResult`: packages/cli/src/types.ts:117
  - `CodemodResult`: packages/cli/src/codemod.ts:179
  - `ComposeResult`: packages/cli/src/compose.ts:45
  - `DependencyOutcome`: packages/cli/src/deps.ts:62
  - `DependencyRecord`: packages/cli/src/report.ts:98
  - `DriveResult`: packages/cli/src/bench/driver.ts:17
  - `EjectReport`: api-sources/codemod.d.ts:278
  - `ExecResult`: packages/cli/src/ports.ts:2
  - `FenceReport`: packages/cli/src/polish.ts:125
  - `FileRecord`: packages/cli/src/report.ts:89
  - `FileReport`: api-sources/codemod.d.ts:112
  - `HarnessResult`: packages/cli/src/harness.ts:81
  - `InitReport`: api-sources/codemod.d.ts:170
  - `MigrateReport`: api-sources/codemod.d.ts:120
  - `MigrationReport`: packages/cli/src/report.ts:111
  - `PolishOutcome`: packages/cli/src/polish.ts:117
  - `PolishResult`: packages/cli/src/polish.ts:93
  - `PreflightResult`: packages/cli/src/preflight.ts:23
  - `RepairResult`: packages/cli/src/repair.ts:13
  - `SiteRecord`: packages/cli/src/report.ts:65
  - `UpgradeRecord`: packages/cli/src/upgrade.ts:105
  - `UpgradeReport`: api-sources/codemod.d.ts:257
- **Proposed:** `XxxReport` for every command or step record (the spec `codemod.d.ts` already uses Report for init / check / migrate / upgrade / eject). Keep `Result` for core's `Result` and types built from it, so a `CheckResult` is never mistaken for a `Result<A, E>`.
- **Rule:** DL-170, DL-157 (spec name first), one name per concept (DL-04)
- **Needs the owner:** yes

### G-ROUNDS

**8. Upper bound on repeated runs: `times`, `maxRounds`, `maxPasses`, `MAX_RERUNS`** (two names, one meaning; 19 sites, 5 exports)

- **Meaning:** The most times a step or loop runs again
- **Names:** `times` (7), `maxRounds` (4), `polishMaxRounds` (2), `AIRLOCK_RETRY_TIMES` (1), `DEFAULT_HARNESS_RUNS` (1), `DEFAULT_MAX_PASSES` (1), `MAX_REPAIR_ROUNDS` (1), `MAX_RERUNS` (1), `maxPasses` (1)
- **Where:**
  - `times`: api-sources/core.d.ts:370 (AirlockRetry), api-sources/schedule.d.ts:164 (RetryOptions), api-sources/schedule.d.ts:224 (RepeatOptions), api-sources/schedule.d.ts:262 (FallbackStep), packages/core/src/airlock.ts:29 (AirlockRetry), packages/schedule/src/retry.ts:50 (RetryOptions), packages/schedule/src/retry.ts:51 (RetryOptions)
  - `maxRounds`: api-sources/codemod.d.ts:234 (PolishOptions), packages/cli/src/polish.ts:80 (PolishOptions), packages/cli/src/repair.ts:170 (repairLoop), packages/cli/src/upgrade.ts:62 (UpgradePolish)
  - `polishMaxRounds`: packages/cli/src/polish.ts:22 (MIGRATION_DEFAULTS), packages/cli/src/polish.ts:23 (MIGRATION_DEFAULTS)
  - `AIRLOCK_RETRY_TIMES`: api-sources/core.d.ts:352
  - `DEFAULT_HARNESS_RUNS`: packages/cli/src/harness.ts:31
  - `DEFAULT_MAX_PASSES`: packages/cli/src/codemod.ts:24
  - `MAX_REPAIR_ROUNDS`: packages/cli/src/repair.ts:10
  - `MAX_RERUNS`: packages/cli/src/bench/stats.ts:21
  - `maxPasses`: packages/cli/src/codemod.ts:38 (CodemodOptions)
- **Proposed:** Keep `times` for `retry` / `repeat` / airlock (Effect's word, decided usage). For the CLI loops pick one of `maxRounds` / `maxPasses` (the polish loop and the codemod fixpoint are the same idea).
- **Rule:** DL-170, DL-157
- **Needs the owner:** yes

### G-ERRSUFFIX

**9. Our own error classes without the `Error` suffix** (naming rule not met; 15 sites, 15 exports)

- **Meaning:** Typed failure classes with no Effect counterpart, or not yet covered by Q51
- **Names:** `AbandonedWork` (1), `AiUnavailable` (1), `CircuitOpen` (1), `ConnectionFailed` (1), `ConstraintViolation` (1), `DbTimeout` (1), `ElicitationDeclined` (1), `KeyedAtCapacity` (1), `LineTooLong` (1), `McpUnauthorized` (1), `RateLimitExceeded` (1), `RpcUnavailable` (1), `StepUnavailable` (1), `Unimplemented` (1), `UniqueViolation` (1)
- **Where:**
  - `AbandonedWork`: api-sources/core.d.ts:706
  - `AiUnavailable`: api-sources/adapter-ai.d.ts:139
  - `CircuitOpen`: api-sources/schedule.d.ts:348
  - `ConnectionFailed`: api-sources/adapter-sql-common.d.ts:74
  - `ConstraintViolation`: api-sources/adapter-sql-common.d.ts:132
  - `DbTimeout`: api-sources/adapter-sql-common.d.ts:111
  - `ElicitationDeclined`: api-sources/adapter-ai.mcp.d.ts:176
  - `KeyedAtCapacity`: api-sources/wire.d.ts:348
  - `LineTooLong`: api-sources/stream.d.ts:333
  - `McpUnauthorized`: api-sources/adapter-ai.mcp.d.ts:60
  - `RateLimitExceeded`: api-sources/schedule.d.ts:387
  - `RpcUnavailable`: api-sources/adapter-orpc.d.ts:122
  - `StepUnavailable`: api-sources/schedule.d.ts:247
  - `Unimplemented`: api-sources/test.d.ts:155
  - `UniqueViolation`: api-sources/adapter-sql-common.d.ts:122
- **Proposed:** Q51 keeps Effect's `XError` names for mapped classes. Proposal: extend the same pattern to our own classes (`CircuitOpenError`, `RateLimitExceededError`, `LineTooLongError`, …) unless the owner keeps short state nouns for core / sync / schedule. `AbandonedWork` is a defect named in G4 (DL-17) and may stay.
- **Rule:** Q51 (pattern), DL-157
- **Needs the owner:** yes

### G-WAITBOUND

**10. Most time to wait for work to stop: `abandonAfter`, `…Deadline`, `exitTimeout`, `detachGrace`** (two names, one meaning; 14 sites, 2 exports)

- **Meaning:** A bound on how long shutdown or release waits for children, releases or detached work before giving up
- **Names:** `deadlineMarginMs` (2), `DEFAULT_RELEASE_DEADLINE_MS` (2), `exitTimeoutMs` (2), `releaseDeadline` (2), `abandonAfter` (1), `backgroundDeadlineMs` (1), `deadline` (1), `detachGraceMs` (1), `leaseDrainDeadline` (1), `leaseDrainDeadlineMs` (1)
- **Where:**
  - `deadlineMarginMs`: api-sources/adapter-lambda.d.ts:41 (LAMBDA_DEFAULTS), api-sources/adapter-lambda.d.ts:94 (LambdaOptions)
  - `DEFAULT_RELEASE_DEADLINE_MS`: api-sources/core.d.ts:939, packages/core/src/resource.ts:10
  - `exitTimeoutMs`: api-sources/adapter-node.d.ts:49 (RUN_MAIN_DEFAULTS), api-sources/adapter-node.d.ts:123 (RunMainOptions)
  - `releaseDeadline`: api-sources/core.d.ts:932 (ResourceOptions), packages/core/src/types.ts:121 (ResourceOptions)
  - `abandonAfter`: api-sources/core.d.ts:698 (ScopeOptions)
  - `backgroundDeadlineMs`: api-sources/wire.d.ts:48 (WIRE_DEFAULTS)
  - `deadline`: api-sources/wire.d.ts:163 (BackgroundOptions)
  - `detachGraceMs`: packages/core/src/types.ts:21 (RunContext)
  - `leaseDrainDeadline`: api-sources/wire.d.ts:276 (HandleOptions)
  - `leaseDrainDeadlineMs`: api-sources/wire.d.ts:49 (WIRE_DEFAULTS)
- **Proposed:** One word family. DL-142 / Q88 chose `detachGrace` (a grace period) for detached work and G4 keeps `abandonAfter` for scopes. Proposal: `…Grace` for "time allowed after a stop request" (`detachGrace`, `exitGrace`, `releaseGrace`, `drainGrace`) and keep `abandonAfter` only if the owner sees a different meaning.
- **Rule:** DL-170, DL-142, DL-168
- **Needs the owner:** yes

### G-DEPWORD

**11. `deps` (ports) vs `Dep` / `dependencies` (npm packages)** (one name, two meanings; 12 sites, 9 exports)

- **Meaning:** G4: `deps` is the plain object of required ports; the cli also uses `Dep…` for npm dependencies
- **Names:** `dependencies` (2), `DepsSource` (2), `applyDependencies` (1), `DependencyChange` (1), `DependencyOutcome` (1), `DependencyPlan` (1), `DependencyRecord` (1), `depsFrom` (1), `DepSource` (1), `planDependencies` (1)
- **Where:**
  - `dependencies`: packages/cli/src/report.ts:140 (MigrationReport), packages/cli/src/report.ts:197 (ReportParts)
  - `DepsSource`: api-sources/adapter-fastify.d.ts:52, api-sources/adapter-hono.d.ts:69
  - `applyDependencies`: packages/cli/src/deps.ts:520
  - `DependencyChange`: packages/cli/src/types.ts:81
  - `DependencyOutcome`: packages/cli/src/deps.ts:62
  - `DependencyPlan`: packages/cli/src/deps.ts:44
  - `DependencyRecord`: packages/cli/src/report.ts:98
  - `depsFrom`: packages/cli/src/upgrade.ts:74 (UpgradeOptions)
  - `DepSource`: packages/cli/src/deps.ts:28
  - `planDependencies`: packages/cli/src/deps.ts:277
- **Proposed:** Keep `deps` for ports only; the npm side spells `dependency` / `Package…` in full (`DependencySource`).
- **Rule:** DL-170, G4 deps, abbreviations
- **Needs the owner:** yes

### G-FINDINGS

**12. `findings` vs `problems` vs `violations` for check output lines** (two names, one meaning; 12 sites, 4 exports)

- **Meaning:** The list of things a check found
- **Names:** `CheckFinding` (2), `findings` (2), `problems` (2), `violations` (2), `findingsAfter` (1), `findingsBefore` (1), `FixMessageFinding` (1), `GateMiss` (1)
- **Where:**
  - `CheckFinding`: api-sources/codemod.d.ts:205, packages/cli/src/types.ts:106
  - `findings`: api-sources/codemod.d.ts:216 (CheckReport), packages/cli/src/types.ts:118 (CheckResult)
  - `problems`: packages/cli/src/preflight.ts:26 (PreflightResult), packages/cli/src/report.ts:175 (MigrationReport)
  - `violations`: packages/cli/src/polish.ts:120 (PolishOutcome), packages/cli/src/polish.ts:126 (FenceReport)
  - `findingsAfter`: packages/cli/src/polish.ts:88 (PolishRound)
  - `findingsBefore`: packages/cli/src/polish.ts:87 (PolishRound)
  - `FixMessageFinding`: packages/lint/src/catalogue.ts:98
  - `GateMiss`: packages/cli/src/harness.ts:68
- **Proposed:** `findings` (DL-165 wording, `CheckFinding`). `issues` stays for schema and config issues (Standard Schema's word).
- **Rule:** DL-165, DL-170
- **Needs the owner:** yes

### G-CLOCK

**13. Time provider: `Clock` (core) vs `TimeSource` (stream) vs a second `Clock` (cli)** (two names, one meaning; 11 sites, 5 exports)

- **Meaning:** The object that gives the current time and sleeps
- **Names:** `monotonic` (5), `Clock` (3), `nodeClock` (1), `nowMs` (1), `TimeSource` (1)
- **Where:**
  - `monotonic`: api-sources/core.d.ts:135 (Clock), api-sources/stream.d.ts:55 (TimeSource), api-sources/test.d.ts:57 (FakeClock), packages/core/src/types.ts:7 (Clock), packages/test/src/fake-clock.ts:14 (FakeClock)
  - `Clock`: api-sources/core.d.ts:132, packages/cli/src/ports.ts:29, packages/core/src/types.ts:4
  - `nodeClock`: packages/cli/src/node-ports.ts:47
  - `nowMs`: packages/cli/src/ports.ts:30 (Clock)
  - `TimeSource`: api-sources/stream.d.ts:52
- **Proposed:** One `Clock` from core (Effect's word, G4 "now / sleep = Clock"); stream takes core's `Clock` with optional `monotonic`; the cli port reuses it or is renamed (its `nowMs()` also breaks DL-168).
- **Rule:** DL-170, DL-157, DL-168
- **Needs the owner:** yes

### G-ERRORS

**14. `errors`: declared failures of an op vs secondary outcomes of a result** (one name, two meanings; 11 sites, 0 exports)

- **Meaning:** `OpSpec.errors` lists the failure classes an op may fail with; `Result.errors` / `Err.errors` hold the secondary outcomes kept next to the main one (DL-46); `CodemodResult.errors` lists write errors
- **Names:** `errors` (11)
- **Where:**
  - `errors`: api-sources/core.d.ts:58 (Err), api-sources/core.d.ts:92 (Result), api-sources/core.d.ts:93 (Result), api-sources/core.d.ts:201 (OpSpec), api-sources/core.d.ts:206 (SpecErrors), packages/cli/src/codemod.ts:189 (CodemodResult), packages/core/src/result.ts:8 (Err), packages/core/src/result.ts:14 (Result), packages/core/src/result.ts:15 (Result), packages/core/src/types.ts:34 (OpSpec), packages/core/src/types.ts:37 (SpecErrors)
- **Proposed:** Keep `errors` for DL-46 secondary outcomes (decided word, converted to `AggregateError`). Rename the op spec field to `failures`, the word every airlock/route option already uses (`toTool`, `opRoute`, `opHandler`).
- **Rule:** DL-170 one name per meaning, Q73a, DL-46
- **Needs the owner:** yes

### G-FATE

**15. `disposition` vs `fate` vs `outcome` vs `classification` for what happens to an Effect site** (two names, one meaning; 10 sites, 7 exports)

- **Meaning:** The migration verdict for one Effect export or call site
- **Names:** `classification` (2), `SiteOutcome` (2), `Classification` (1), `disposition` (1), `DraftFate` (1), `ImportLevelDisposition` (1), `MappedDisposition` (1), `TargetKind` (1)
- **Where:**
  - `classification`: api-sources/codemod.d.ts:52 (Mapping), api-sources/codemod.d.ts:88 (TodoSite)
  - `SiteOutcome`: packages/cli/src/report.ts:8, packages/lint/src/mapping.ts:32
  - `Classification`: api-sources/codemod.d.ts:11
  - `disposition`: api-sources/codemod.d.ts:50 (Mapping)
  - `DraftFate`: packages/cli/src/report-sites.ts:22
  - `ImportLevelDisposition`: api-sources/codemod.d.ts:41
  - `MappedDisposition`: api-sources/codemod.d.ts:38
  - `TargetKind`: packages/cli/src/report.ts:14
- **Proposed:** One word (`disposition` is the spec and audit word); owner.
- **Rule:** DL-170
- **Needs the owner:** yes

### G-MIGRATE

**16. `migrate` vs `codemod` vs `migration` for the Effect rewrite** (two names, one meaning; 9 sites, 9 exports)

- **Meaning:** The command and step that rewrites Effect code to better-effect
- **Names:** `CodemodOptions` (1), `CodemodResult` (1), `CodemodWriteError` (1), `migrate` (1), `MigrateOptions` (1), `MigrateReport` (1), `MIGRATION_DEFAULTS` (1), `MigrationReport` (1), `runCodemod` (1)
- **Where:**
  - `CodemodOptions`: packages/cli/src/codemod.ts:33
  - `CodemodResult`: packages/cli/src/codemod.ts:179
  - `CodemodWriteError`: packages/cli/src/codemod.ts:173
  - `migrate`: api-sources/codemod.d.ts:296
  - `MigrateOptions`: api-sources/codemod.d.ts:95
  - `MigrateReport`: api-sources/codemod.d.ts:120
  - `MIGRATION_DEFAULTS`: packages/cli/src/polish.ts:22
  - `MigrationReport`: packages/cli/src/report.ts:111
  - `runCodemod`: packages/cli/src/codemod.ts:666
- **Proposed:** The spec's public verb `migrate` for the command and its types (`MigrateOptions`, `MigrateReport`); "codemod" stays the docs word for the mechanism, not an export name.
- **Rule:** DL-170, spec name (codemod.d.ts)
- **Needs the owner:** yes

### V-Q51

**17. Decided by Q51, not yet applied: AiRateLimitError (not AiRateLimited); AiQuotaExhaustedError (not AiQuotaExceeded); AiAuthenticationError (not AiAuthFailed); AiContentPolicyError (not AiContentFiltered); AiInvalidRequestError (not AiInvalidRequest); AiInvalidOutputError (not AiInvalidOutput); AiUnknownError (not AiError); McpTimeoutError (not McpTimeout); DeadlockError (not Deadlock)** (decided, not yet applied; 9 sites, 9 exports)

- **Meaning:** Error class: Effect ai/AiError.RateLimitError; Error class: Effect ai/AiError.QuotaExhaustedError; Error class: Effect ai/AiError.AuthenticationError; Error class: Effect ai/AiError.ContentPolicyError; Error class: Effect ai/AiError.InvalidRequestError; Effect ai/AiError.InvalidUserInputError; Error class: Effect ai/AiError.InvalidResponseError; Effect ai/AiError.InvalidOutputError; Effect ai/AiError.StructuredOutputError; Error class: Effect ai/AiError.UnknownError; Error class: Effect ai/McpClientError.TimeoutError; Error class: Effect sql/SqlError.DeadlockError
- **Names:** `AiAuthFailed` (1), `AiContentFiltered` (1), `AiError` (1), `AiInvalidOutput` (1), `AiInvalidRequest` (1), `AiQuotaExceeded` (1), `AiRateLimited` (1), `Deadlock` (1), `McpTimeout` (1)
- **Where:**
  - `AiAuthFailed`: api-sources/adapter-ai.d.ts:108
  - `AiContentFiltered`: api-sources/adapter-ai.d.ts:121
  - `AiError`: api-sources/adapter-ai.d.ts:161
  - `AiInvalidOutput`: api-sources/adapter-ai.d.ts:152
  - `AiInvalidRequest`: api-sources/adapter-ai.d.ts:129
  - `AiQuotaExceeded`: api-sources/adapter-ai.d.ts:100
  - `AiRateLimited`: api-sources/adapter-ai.d.ts:91
  - `Deadlock`: api-sources/adapter-sql-common.d.ts:85
  - `McpTimeout`: api-sources/adapter-ai.mcp.d.ts:52
- **Proposed:** Apply Q51: AiRateLimitError (not AiRateLimited); AiQuotaExhaustedError (not AiQuotaExceeded); AiAuthenticationError (not AiAuthFailed); AiContentPolicyError (not AiContentFiltered); AiInvalidRequestError (not AiInvalidRequest); AiInvalidOutputError (not AiInvalidOutput); AiUnknownError (not AiError); McpTimeoutError (not McpTimeout); DeadlockError (not Deadlock).
- **Rule:** Q51
- **Needs the owner:** no (decided)

### G-GATE

**18. `gate`: the sync primitive (Q57) vs a benchmark threshold** (one name, two meanings; 9 sites, 5 exports)

- **Meaning:** `gate()` / `Gate` open and close repeatedly (Q57); the cli bench uses `gate` for a pass/fail threshold
- **Names:** `gate` (5), `Gate` (1), `GATE_LIMITS` (1), `GateMiss` (1), `GateOptions` (1)
- **Where:**
  - `gate`: api-sources/sync.d.ts:274, packages/cli/src/bench-command.ts:15 (BenchOptions), packages/cli/src/harness.ts:47 (HarnessOptions), packages/cli/src/harness.ts:70 (GateMiss), packages/cli/src/upgrade.ts:80 (UpgradeOptions)
  - `Gate`: api-sources/sync.d.ts:261
  - `GATE_LIMITS`: packages/cli/src/harness.ts:15
  - `GateMiss`: packages/cli/src/harness.ts:68
  - `GateOptions`: api-sources/sync.d.ts:255
- **Proposed:** Keep `gate` for Q57; the bench uses `threshold` / `budget` (`THRESHOLDS`, `ThresholdMiss`).
- **Rule:** Q57, DL-170
- **Needs the owner:** yes

### G-AITYPES

**19. AI option and result types still named after `generate` / `stream`** (two names, one meaning; 8 sites, 8 exports)

- **Meaning:** Types of the Q70 ops `generateText` / `generateObject` / `streamText`
- **Names:** `AiStream` (1), `embed` (1), `Embeddings` (1), `EmbedOptions` (1), `Generated` (1), `GenerateOptions` (1), `SdkGenerateOptions` (1), `StreamOptions` (1)
- **Where:**
  - `AiStream`: api-sources/adapter-ai.d.ts:278
  - `embed`: api-sources/adapter-ai.d.ts:323
  - `Embeddings`: api-sources/adapter-ai.d.ts:307
  - `EmbedOptions`: api-sources/adapter-ai.d.ts:304
  - `Generated`: api-sources/adapter-ai.d.ts:233
  - `GenerateOptions`: api-sources/adapter-ai.d.ts:226
  - `SdkGenerateOptions`: api-sources/adapter-ai.d.ts:216
  - `StreamOptions`: api-sources/adapter-ai.d.ts:259
- **Proposed:** `GenerateTextOptions`, `GenerateObjectOptions`, `StreamTextOptions` and their result types (follow Q70); `embed` is outside Q70 and stays unless the owner wants `embedMany`-style names.
- **Rule:** Q70, DL-157
- **Needs the owner:** yes

### G-SEVERITY

**20. `Severity` vs `RuleLevel` (and `level`)** (two names, one meaning; 8 sites, 3 exports)

- **Meaning:** How strongly a rule reports: error, warn or off
- **Names:** `severity` (4), `Severity` (2), `level` (1), `RuleLevel` (1)
- **Where:**
  - `severity`: api-sources/codemod.d.ts:207 (CheckFinding), api-sources/lint.d.ts:74 (RuleMeta), packages/lint/src/catalogue.ts:29 (CatalogueRow), packages/lint/src/types.ts:99 (RuleMeta)
  - `Severity`: api-sources/lint.d.ts:60, packages/lint/src/types.ts:91
  - `level`: packages/lint/src/presets.ts:26 (BorrowedRule)
  - `RuleLevel`: packages/lint/src/presets.ts:12
- **Proposed:** `Severity` (ESLint calls it rule severity; the spec name).
- **Rule:** DL-157, DL-170
- **Needs the owner:** yes

### G-BACKGROUND

**21. `background` vs `waitUntil` for detached work** (two names, one meaning; 8 sites, 2 exports)

- **Meaning:** The sink for detached work (G4: `waitUntil` replaces `background.spawn`)
- **Names:** `waitUntil` (4), `background` (1), `Background` (1), `backgroundCapacity` (1), `BackgroundOptions` (1)
- **Where:**
  - `waitUntil`: api-sources/adapter-workers.d.ts:51 (WorkersExecutionContext), api-sources/core.d.ts:282 (OpContext), packages/core/src/types.ts:17 (RunContext), packages/core/src/types.ts:54 (OpContext)
  - `background`: api-sources/wire.d.ts:153 (WireOptions)
  - `Background`: api-sources/wire.d.ts:180
  - `backgroundCapacity`: api-sources/wire.d.ts:47 (WIRE_DEFAULTS)
  - `BackgroundOptions`: api-sources/wire.d.ts:159
- **Proposed:** `waitUntil` everywhere (G4, DL-102); the wire option for the sink's capacity and grace becomes `waitUntil: { capacity, detachGrace }` or similar; owner.
- **Rule:** DL-102, DL-142, DL-170
- **Needs the owner:** yes

### G-IDLE

**22. `idle` as a duration vs `idle` as "no tasks running"; `idleTtl` / `idleTimeout`** (one name, two meanings; 8 sites, 2 exports)

- **Meaning:** DL-168 uses `idle` as a duration name; `TaskSlot.idle` / `TaskMap.idle` is a promise that settles when no task runs; leaseMap / lazy use `idleTtl`; stream has `idleTimeout()`
- **Names:** `idle` (2), `idleTtl` (2), `idleTimeout` (1), `IdleTimeoutOptions` (1), `keyedIdleTtlMs` (1), `lazyIdleTtlMs` (1)
- **Where:**
  - `idle`: api-sources/sync.d.ts:307 (TaskSlot), api-sources/sync.d.ts:327 (TaskMap)
  - `idleTtl`: api-sources/wire.d.ts:289 (LazyOptions), api-sources/wire.d.ts:360 (KeyedOptions)
  - `idleTimeout`: api-sources/stream.d.ts:322
  - `IdleTimeoutOptions`: api-sources/stream.d.ts:308
  - `keyedIdleTtlMs`: api-sources/wire.d.ts:51 (WIRE_DEFAULTS)
  - `lazyIdleTtlMs`: api-sources/wire.d.ts:52 (WIRE_DEFAULTS)
- **Proposed:** `idle` only as the duration (DL-168 example); the TaskSlot / TaskMap promise becomes `whenEmpty()` (Q66, decided); `idleTtl` → `idle`; the stream function keeps a verb-like name (owner).
- **Rule:** DL-168, Q66, DL-170
- **Needs the owner:** partly: idleTtl → idle and the stream name

### G-ONERROR

**23. `onError` vs `onDefect` for the unexpected-error reporter; `onFailure`** (two names, one meaning; 7 sites, 1 exports)

- **Meaning:** A callback that reports an unexpected thrown error (defect)
- **Names:** `onError` (4), `ErrorReporter` (1), `onDefect` (1), `onFailure` (1)
- **Where:**
  - `onError`: api-sources/adapter-lambda.d.ts:96 (LambdaOptions), api-sources/adapter-workers.d.ts:148 (WorkerOptions), api-sources/wire.d.ts:155 (WireOptions), api-sources/wire.d.ts:274 (HandleOptions)
  - `ErrorReporter`: api-sources/wire.d.ts:58
  - `onDefect`: api-sources/adapter-ai.mcp.d.ts:127 (McpToolExtras)
  - `onFailure`: api-sources/adapter-lambda.d.ts:86 (LambdaOptions)
- **Proposed:** `onDefect` where only defects reach the callback (G4 "Defect"), `onFailure` stays for the typed-failure mapping of the Lambda airlock. `onError` is the Hono / Node word; the owner picks.
- **Rule:** DL-157, DL-170, G4 Defect / Failure
- **Needs the owner:** yes

### G-MEMOCLEAR

**24. `clear` vs `invalidateAll` on a memo** (two names, one meaning; 7 sites, 0 exports)

- **Meaning:** Remove every entry: `clear()` drops the memory entries only, `invalidateAll()` drops memory and store
- **Names:** `invalidate` (3), `clear` (2), `invalidateAll` (1), `invalidateIf` (1)
- **Where:**
  - `invalidate`: api-sources/cache.d.ts:112 (Memoised), api-sources/wire.d.ts:319 (Lazy), api-sources/wire.d.ts:405 (Keyed)
  - `clear`: api-sources/cache.d.ts:114 (Memoised), api-sources/wire.d.ts:407 (Keyed)
  - `invalidateAll`: api-sources/cache.d.ts:131 (Memoised)
  - `invalidateIf`: api-sources/cache.d.ts:129 (Memoised)
- **Proposed:** Two near-synonyms with different reach. Proposal: one method `invalidateAll({ store?: boolean })`, or names that say the reach (`clearMemory`); owner.
- **Rule:** DL-170
- **Needs the owner:** yes

### G-ATTEMPT

**25. `AttemptEvent` (spec) vs `RetryInfo` (package) for the per-attempt record** (two names, one meaning; 6 sites, 6 exports)

- **Meaning:** What `onAttempt` and a policy receive about one attempt
- **Names:** `AttemptEvent` (1), `AttemptPosition` (1), `PolicyInfo` (1), `RetryFailureInfo` (1), `RetryInfo` (1), `RetryValueInfo` (1)
- **Where:**
  - `AttemptEvent`: api-sources/schedule.d.ts:113
  - `AttemptPosition`: api-sources/schedule.d.ts:98
  - `PolicyInfo`: api-sources/schedule.d.ts:45
  - `RetryFailureInfo`: packages/schedule/src/retry.ts:17
  - `RetryInfo`: packages/schedule/src/retry.ts:32
  - `RetryValueInfo`: packages/schedule/src/retry.ts:25
- **Proposed:** One family; the spec's `AttemptEvent` for `onAttempt`, `…Info` only for the policy input if the shapes stay different.
- **Rule:** DL-170, spec name
- **Needs the owner:** yes

### G-DUPNAME

**26. One export name declared separately in unrelated modules** (one name, two meanings; 6 sites, 6 exports)

- **Meaning:** The same exported name has its own declaration in two module families (spec file and its package count as one family)
- **Names:** `Confidence` (2), `GeneratedModuleId` (2), `TargetPackage` (2)
- **Where:**
  - `Confidence`: packages/cli/src/report.ts:11, packages/lint/src/mapping.ts:35
  - `GeneratedModuleId`: packages/cli/src/types.ts:50, packages/lint/src/mapping.ts:38
  - `TargetPackage`: api-sources/codemod.d.ts:19, packages/lint/src/mapping.ts:45
- **Proposed:** Names: `TargetPackage` (cli, lint), `GeneratedModuleId` (cli, lint), `Confidence` (cli, lint). The cli and lint copies look like one meaning declared twice (re-export one declaration); `TargetPackage` in the cli spec and the lint package may differ. Names already in another group (`Clock`, `map`, `tap`, `Lease`) are counted there.
- **Rule:** DL-170
- **Needs the owner:** yes (mechanical unless the meanings differ)

### G-MAPTAP

**27. `map` / `tap` exported by both core and stream** (one name, two meanings; 6 sites, 6 exports)

- **Meaning:** core `map` transforms an op's value; stream `map(fn, { concurrency })` (Q60) transforms each item
- **Names:** `map` (3), `tap` (3)
- **Where:**
  - `map`: api-sources/core.d.ts:547, api-sources/stream.d.ts:94, packages/core/src/transform.ts:13
  - `tap`: api-sources/core.d.ts:559, api-sources/stream.d.ts:108, packages/core/src/transform.ts:35
- **Proposed:** Keep both (same idea at two levels, like `Array.prototype.map` and iterator helpers); listed for the owner to confirm.
- **Rule:** Q60, DL-131
- **Needs the owner:** yes (confirm)

### G-TRACETYPES

**28. `Traced…` option types after Q53 `withSpan`** (two names, one meaning; 6 sites, 6 exports)

- **Meaning:** Option types of the tracing wrapper
- **Names:** `TracedAttributes` (1), `TracedBaseOptions` (1), `TracedChildOptions` (1), `TracedLink` (1), `TracedOptions` (1), `TracedRootOptions` (1)
- **Where:**
  - `TracedAttributes`: api-sources/otel.d.ts:58
  - `TracedBaseOptions`: api-sources/otel.d.ts:64
  - `TracedChildOptions`: api-sources/otel.d.ts:101
  - `TracedLink`: api-sources/otel.d.ts:61
  - `TracedOptions`: api-sources/otel.d.ts:110
  - `TracedRootOptions`: api-sources/otel.d.ts:87
- **Proposed:** `SpanAttributes`, `SpanLink`, `WithSpanOptions` (and root / child variants) to follow Q53.
- **Rule:** Q53, DL-170
- **Needs the owner:** yes

### G-TAG

**29. `Tag` vs `name` for the error-name literal in type helpers** (two names, one meaning; 6 sites, 5 exports)

- **Meaning:** The literal `name` of a `NamedError` (DL-58 replaced `_tag` with `name`)
- **Names:** `TagOf` (2), `UnknownTags` (2), `NoExtraTags` (1), `tag` (1)
- **Where:**
  - `TagOf`: api-sources/core.d.ts:577, packages/core/src/types.ts:74
  - `UnknownTags`: api-sources/core.d.ts:586, packages/core/src/types.ts:78
  - `NoExtraTags`: api-sources/adapter-ai.d.ts:347
  - `tag`: api-sources/adapter-ai.d.ts:366 (ToolFailureOutput)
- **Proposed:** `NameOf`, `UnknownNames`, `NoExtraNames` (Q73a: `name` says which error class it is). Alternative: keep "tag" as the TypeScript term for a discriminant.
- **Rule:** Q73a, DL-58, DL-170
- **Needs the owner:** yes

### G-MAPPING

**30. `Mapping` vs `MappingEntry` vs `MappingRow`** (two names, one meaning; 5 sites, 5 exports)

- **Meaning:** One row of the Effect → better-effect mapping table
- **Names:** `Mapping` (1), `MAPPING` (1), `MappingEntry` (1), `MappingRow` (1), `mappings` (1)
- **Where:**
  - `Mapping`: api-sources/codemod.d.ts:44
  - `MAPPING`: packages/lint/src/mapping.ts:354
  - `MappingEntry`: packages/lint/src/mapping.ts:85
  - `MappingRow`: packages/cli/src/report.ts:30
  - `mappings`: api-sources/codemod.d.ts:299
- **Proposed:** `MappingEntry` for one row, `mappings` / `MAPPING` for the table; owner.
- **Rule:** DL-170
- **Needs the owner:** yes

### G-RULEID

**31. `RuleName` vs `RuleId` for a lint rule identifier** (two names, one meaning; 5 sites, 5 exports)

- **Meaning:** The identifier of one lint rule (spec: "Every rule id, without the plugin namespace")
- **Names:** `QualifiedRuleName` (2), `RuleName` (2), `RuleId` (1)
- **Where:**
  - `QualifiedRuleName`: api-sources/lint.d.ts:58, packages/lint/src/types.ts:88
  - `RuleName`: api-sources/lint.d.ts:15, packages/lint/src/types.ts:9
  - `RuleId`: packages/lint/src/mapping.ts:10
- **Proposed:** `RuleId` (ESLint's own field is `ruleId`, DL-157 platform first) and `QualifiedRuleId`; or `RuleName` everywhere. Note `RuleId` in the lint package names migration rules only.
- **Rule:** DL-157, DL-170
- **Needs the owner:** yes

### G-LEASE

**32. `Lease`: core holder (dropped by DL-148) vs wire `Lease` and `lease(key)` (Q68)** (one name, two meanings; 5 sites, 2 exports)

- **Meaning:** Core's `Lease` / `lease.adopt` are dropped (DL-148); Q68 uses `lease(key)` on `leaseMap`; wire `Lazy.lease` returns a `Lease<T>`
- **Names:** `adopt` (2), `Lease` (2), `lease` (1)
- **Where:**
  - `adopt`: api-sources/core.d.ts:924 (Lease), api-sources/core.d.ts:926 (Lease)
  - `Lease`: api-sources/core.d.ts:922, api-sources/wire.d.ts:261
  - `lease`: api-sources/wire.d.ts:309 (Lazy)
- **Proposed:** Drop core `Lease` (DL-148, decided); keep "lease" for leaseMap and `lazy` (Q68). Owner confirms `Lazy.lease` keeps the word.
- **Rule:** DL-148, Q68
- **Needs the owner:** partly: Lazy.lease

### V-DL-169

**33. Decided by DL-169, not yet applied: retryOnError + retry() policy fields; default isTransient (not transient, TransientClass)** (decided, not yet applied; 5 sites, 1 exports)

- **Meaning:** Airlock retry options (same as retry())
- **Names:** `transient` (4), `TransientClass` (1)
- **Where:**
  - `transient`: api-sources/core.d.ts:402 (TransientAirlockOptions), api-sources/core.d.ts:415 (NoRetryAirlockOptions), packages/core/src/airlock.ts:39 (TransientAirlockOptions), packages/core/src/airlock.ts:47 (NoRetryAirlockOptions)
  - `TransientClass`: api-sources/core.d.ts:349
- **Proposed:** Apply DL-169: retryOnError + retry() policy fields; default isTransient (not transient, TransientClass).
- **Rule:** DL-169, Q89.3
- **Needs the owner:** no (decided)

### G-BATCH

**34. `maxBatch` vs `batchSize` vs `agentBatchSize`** (two names, one meaning; 5 sites, 0 exports)

- **Meaning:** How many items go in one batch
- **Names:** `agentBatchSize` (2), `batchSize` (2), `maxBatch` (1)
- **Where:**
  - `agentBatchSize`: api-sources/lint.d.ts:100 (CHECK_DEFAULTS), packages/lint/src/check-defaults.ts:4 (CheckDefaults)
  - `batchSize`: api-sources/codemod.d.ts:199 (CheckOptions), packages/cli/src/check.ts:27 (CheckOptions)
  - `maxBatch`: api-sources/cache.d.ts:190 (BatchOptions)
- **Proposed:** `batchSize` (DL-165 flag `--batch-size`); the cache batcher may keep DataLoader's `maxBatchSize`; owner.
- **Rule:** DL-165, DL-157, DL-170
- **Needs the owner:** yes

### G-CHANGED

**35. `changedFiles` vs `filesChanged`** (two names, one meaning; 5 sites, 0 exports)

- **Meaning:** The files a step changed
- **Names:** `changedFiles` (3), `filesChanged` (2)
- **Where:**
  - `changedFiles`: packages/cli/src/codemod.ts:182 (CodemodResult), packages/cli/src/compose.ts:46 (ComposeResult), packages/cli/src/repair.ts:17 (RepairResult)
  - `filesChanged`: packages/cli/src/polish.ts:89 (PolishRound), packages/cli/src/report.ts:131 (MigrationReport)
- **Proposed:** `changedFiles` (adjective first, like `changed`); mechanical.
- **Rule:** DL-170
- **Needs the owner:** yes (mechanical)

### G-TOOLTYPES

**36. `Options` vs `Config` and the old `opTool` word in tool type names** (two names, one meaning; 4 sites, 4 exports)

- **Meaning:** Option types of `toTool` / `toMcpTool` (Q72: related type names were proposed, not decided)
- **Names:** `McpToolExtras` (1), `McpToolOptions` (1), `OpToolConfig` (1), `OpToolOptions` (1)
- **Where:**
  - `McpToolExtras`: api-sources/adapter-ai.mcp.d.ts:121
  - `McpToolOptions`: api-sources/adapter-ai.mcp.d.ts:142
  - `OpToolConfig`: api-sources/adapter-ai.d.ts:375
  - `OpToolOptions`: api-sources/adapter-ai.d.ts:358
- **Proposed:** `ToolOptions` / `McpToolOptions` (Q72 `toTool`), and one suffix `Options` instead of `Config` for an options object.
- **Rule:** Q72, DL-170
- **Needs the owner:** yes

### V-Q64

**37. Decided by Q64, not yet applied: assertOk / assertFailure (not expectOk, expectFailure)** (decided, not yet applied; 4 sites, 4 exports)

- **Meaning:** Test helpers that unwrap a Result
- **Names:** `expectFailure` (2), `expectOk` (2)
- **Where:**
  - `expectFailure`: api-sources/test.d.ts:201, packages/test/src/expect.ts:67
  - `expectOk`: api-sources/test.d.ts:190, packages/test/src/expect.ts:61
- **Proposed:** Apply Q64: assertOk / assertFailure (not expectOk, expectFailure).
- **Rule:** Q64
- **Needs the owner:** no (decided)

### G-SPELLING

**38. British spellings in identifiers (DL-149: US spelling)** (naming rule not met; 4 sites, 3 exports)

- **Meaning:** Identifiers spelled the British way
- **Names:** `catalogue` (1), `licence` (1), `Memoised` (1), `summarise` (1)
- **Where:**
  - `catalogue`: api-sources/lint.d.ts:211
  - `licence`: packages/cli/src/report.ts:101 (DependencyRecord)
  - `Memoised`: api-sources/cache.d.ts:109
  - `summarise`: api-sources/codemod.d.ts:302
- **Proposed:** `Memoized` (the package already exports it), `summarize`, `catalog`, `license`.
- **Rule:** DL-149
- **Needs the owner:** no (DL-149 decided)

### G-SENDPUB

**39. `send` vs `publish` for putting a message in** (two names, one meaning; 4 sites, 0 exports)

- **Meaning:** Hand a message to `channel` (send / trySend) or to `topic` (publish / tryPublish)
- **Names:** `publish` (1), `send` (1), `tryPublish` (1), `trySend` (1)
- **Where:**
  - `publish`: api-sources/sync.d.ts:170 (Topic)
  - `send`: api-sources/sync.d.ts:72 (Sender)
  - `tryPublish`: api-sources/sync.d.ts:172 (Topic)
  - `trySend`: api-sources/sync.d.ts:74 (Sender)
- **Proposed:** Keep both: `publish` is the broker word that goes with `topic` (Q55) and `send` goes with `channel` (Q56). Listed so the owner confirms it is deliberate.
- **Rule:** Q55, Q56
- **Needs the owner:** yes (confirm)

### G-SHORTNOUN

**40. Shortened nouns after Q63: `breaker`** (two names, one meaning; 3 sites, 3 exports)

- **Meaning:** Circuit breaker factory and types (G4 "circuit breaker")
- **Names:** `breaker` (1), `BREAKER_DEFAULTS` (1), `BreakerOptions` (1)
- **Where:**
  - `breaker`: api-sources/schedule.d.ts:362
  - `BREAKER_DEFAULTS`: api-sources/schedule.d.ts:327
  - `BreakerOptions`: api-sources/schedule.d.ts:337
- **Proposed:** `circuitBreaker` / `CircuitBreakerOptions`, as Q63 reverted `limiter` to `rateLimiter`. Effect has no circuit breaker, so DL-157 falls to the common JS name (opossum, cockatiel say "circuit breaker").
- **Rule:** Q63 (analogy), DL-157
- **Needs the owner:** yes

### V-DL-148

**41. Decided by DL-148, not yet applied: none: resource() / pool.acquire() return the value, released when the op ends (not Lease, adopt)** (decided, not yet applied; 3 sites, 1 exports)

- **Meaning:** Release holder for core resources
- **Names:** `adopt` (2), `Lease` (1)
- **Where:**
  - `adopt`: api-sources/core.d.ts:924 (Lease), api-sources/core.d.ts:926 (Lease)
  - `Lease`: api-sources/core.d.ts:922
- **Proposed:** Apply DL-148: none: resource() / pool.acquire() return the value, released when the op ends (not Lease, adopt).
- **Rule:** DL-148
- **Needs the owner:** no (decided)

### G-SHORT

**42. Single-letter property names (DL-138)** (naming rule not met; 3 sites, 0 exports)

- **Meaning:** DL-138: all argument and parameter names are meaningful, no single letters
- **Names:** `k` (2), `n` (1)
- **Where:**
  - `k`: api-sources/schedule.d.ts:279 (ProvidedByAll), api-sources/schedule.d.ts:280 (ProvidedByAll)
  - `n`: packages/cli/src/bench/stats.ts:4 (Series)
- **Proposed:** Spell the role (`key`, `count`); DL-138 is about parameters, so the owner confirms it covers type-level keys too.
- **Rule:** DL-138
- **Needs the owner:** yes (scope of DL-138)

### G-GROUP

**43. `UNKNOWN_GROUP` vs `UNMAPPED_GROUP`** (two names, one meaning; 2 sites, 2 exports)

- **Meaning:** Report group of a site with no mapping entry (`unknown`) or no mapping key (`unmapped`)
- **Names:** `UNKNOWN_GROUP` (1), `UNMAPPED_GROUP` (1)
- **Where:**
  - `UNKNOWN_GROUP`: packages/cli/src/report.ts:24
  - `UNMAPPED_GROUP`: packages/cli/src/report-sites.ts:6
- **Proposed:** One group if the two cases mean the same to the reader; otherwise names that say the difference; owner.
- **Rule:** DL-170
- **Needs the owner:** yes

### G-OVERFLOW

**44. `Overflow` vs `BufferOverflow`** (two names, one meaning; 2 sites, 2 exports)

- **Meaning:** What a bounded buffer does when full: "wait" | "drop" | "slide" (the stream spec says "same three words as Overflow")
- **Names:** `BufferOverflow` (1), `Overflow` (1)
- **Where:**
  - `BufferOverflow`: api-sources/stream.d.ts:224
  - `Overflow`: api-sources/sync.d.ts:38
- **Proposed:** One exported type `Overflow`; stream imports or re-declares it under the same name.
- **Rule:** DL-170
- **Needs the owner:** yes

### G-SHADOW

**45. Exports that shadow a platform global or DOMException name** (naming rule not met; 2 sites, 2 exports)

- **Meaning:** DL-144: our names never reuse a platform-provided name; Q74 avoided `Algorithm` for the same reason
- **Names:** `TimeoutError` (1), `WorkerOptions` (1)
- **Where:**
  - `TimeoutError`: api-sources/core.d.ts:513
  - `WorkerOptions`: api-sources/adapter-workers.d.ts:118
- **Proposed:** `TimeoutError` in the core spec is already decided (DL-144 → `TimeoutLimitError`; the package already ships it). `WorkerOptions` (Workers airlock spec) is a DOM global type (`new Worker(url, options)`); proposal `WorkerHandlerOptions`, matching `workerHandler` (owner).
- **Rule:** DL-144, Q51, Q74
- **Needs the owner:** per name (see list)

### V-Q59

**46. Decided by Q59, not yet applied: RunOptions (not RunContext)** (decided, not yet applied; 2 sites, 2 exports)

- **Meaning:** Options-last argument of run
- **Names:** `RunContext` (2)
- **Where:**
  - `RunContext`: api-sources/core.d.ts:154, packages/core/src/types.ts:10
- **Proposed:** Apply Q59: RunOptions (not RunContext).
- **Rule:** Q59
- **Needs the owner:** no (decided)

### V-Q70

**47. Decided by Q70, not yet applied: generateText (not generate); streamText (not stream)** (decided, not yet applied; 2 sites, 2 exports)

- **Meaning:** AI model call that returns text; AI model call that streams text
- **Names:** `generate` (1), `stream` (1)
- **Where:**
  - `generate`: api-sources/adapter-ai.d.ts:250
  - `stream`: api-sources/adapter-ai.d.ts:295
- **Proposed:** Apply Q70: generateText (not generate); streamText (not stream).
- **Rule:** Q70
- **Needs the owner:** no (decided)

### V-Q72

**48. Decided by Q72, not yet applied: toTool (not opTool); toMcpTool (not mcpTool)** (decided, not yet applied; 2 sites, 2 exports)

- **Meaning:** Convert an op to an AI SDK tool; Convert an op to an MCP server tool callback
- **Names:** `mcpTool` (1), `opTool` (1)
- **Where:**
  - `mcpTool`: api-sources/adapter-ai.mcp.d.ts:162
  - `opTool`: api-sources/adapter-ai.d.ts:432
- **Proposed:** Apply Q72: toTool (not opTool); toMcpTool (not mcpTool).
- **Rule:** Q72
- **Needs the owner:** no (decided)

### V-Q68

**49. Decided by Q68, not yet applied: leaseMap(...) / LeaseMap (not keyed); lease(key) (not get)** (decided, not yet applied; 2 sites, 1 exports)

- **Meaning:** One shared resource per key, opened once, closed after the last lease and the idle time; Take a lease on a leaseMap entry
- **Names:** `get` (1), `keyed` (1)
- **Where:**
  - `get`: api-sources/wire.d.ts:389 (Keyed)
  - `keyed`: api-sources/wire.d.ts:419
- **Proposed:** Apply Q68: leaseMap(...) / LeaseMap (not keyed); lease(key) (not get).
- **Rule:** Q68
- **Needs the owner:** no (decided)

### V-Q65

**50. Decided by Q65, not yet applied: clock.setTime (not set)** (decided, not yet applied; 2 sites, 0 exports)

- **Meaning:** Move the fake clock to a time
- **Names:** `set` (2)
- **Where:**
  - `set`: api-sources/test.d.ts:81 (FakeClock), packages/test/src/fake-clock.ts:16 (FakeClock)
- **Proposed:** Apply Q65: clock.setTime (not set).
- **Rule:** Q65
- **Needs the owner:** no (decided)

### V-Q66

**51. Decided by Q66, not yet applied: whenEmpty (not idle)** (decided, not yet applied; 2 sites, 0 exports)

- **Meaning:** Wait until a taskMap / taskSlot has no running tasks (live)
- **Names:** `idle` (2)
- **Where:**
  - `idle`: api-sources/sync.d.ts:307 (TaskSlot), api-sources/sync.d.ts:327 (TaskMap)
- **Proposed:** Apply Q66: whenEmpty (not idle).
- **Rule:** Q66
- **Needs the owner:** no (decided)

### V-Q53

**52. Decided by Q53, not yet applied: withSpan (not traced)** (decided, not yet applied; 1 sites, 1 exports)

- **Meaning:** Run an op inside a tracing span
- **Names:** `traced` (1)
- **Where:**
  - `traced`: api-sources/otel.d.ts:155
- **Proposed:** Apply Q53: withSpan (not traced).
- **Rule:** Q53
- **Needs the owner:** no (decided)

### V-Q60

**53. Decided by Q60, not yet applied: map(fn, { concurrency }) (not mapOp)** (decided, not yet applied; 1 sites, 1 exports)

- **Meaning:** Map a stream with an async function
- **Names:** `mapOp` (1)
- **Where:**
  - `mapOp`: api-sources/stream.d.ts:177
- **Proposed:** Apply Q60: map(fn, { concurrency }) (not mapOp).
- **Rule:** Q60, DL-131
- **Needs the owner:** no (decided)

### V-Q63

**54. Decided by Q63, not yet applied: rateLimiter / RateLimiter (not limiter)** (decided, not yet applied; 1 sites, 1 exports)

- **Meaning:** Guard that caps how often a key may run a call
- **Names:** `limiter` (1)
- **Where:**
  - `limiter`: api-sources/schedule.d.ts:403
- **Proposed:** Apply Q63: rateLimiter / RateLimiter (not limiter).
- **Rule:** Q63
- **Needs the owner:** no (decided)

### V-Q69

**55. Decided by Q69, not yet applied: KeyValueStore (not Kv)** (decided, not yet applied; 1 sites, 1 exports)

- **Meaning:** Key-value storage port type
- **Names:** `Kv` (1)
- **Where:**
  - `Kv`: api-sources/cache.d.ts:30
- **Proposed:** Apply Q69: KeyValueStore (not Kv).
- **Rule:** Q69
- **Needs the owner:** no (decided)

### V-Q71

**56. Decided by Q71, not yet applied: McpUnsupportedError { capability } (not McpUnavailable)** (decided, not yet applied; 1 sites, 1 exports)

- **Meaning:** MCP client: the server lacks a capability
- **Names:** `McpUnavailable` (1)
- **Where:**
  - `McpUnavailable`: api-sources/adapter-ai.mcp.d.ts:43
- **Proposed:** Apply Q71: McpUnsupportedError { capability } (not McpUnavailable).
- **Rule:** Q71, Q77
- **Needs the owner:** no (decided)

### V-Q76

**57. Decided by Q76, not yet applied: SerializationError { code: '40001', cause } (not SerializationFailure)** (decided, not yet applied; 1 sites, 1 exports)

- **Meaning:** SQL serialization conflict (SQLSTATE 40001)
- **Names:** `SerializationFailure` (1)
- **Where:**
  - `SerializationFailure`: api-sources/adapter-sql-common.d.ts:96
- **Proposed:** Apply Q76: SerializationError { code: '40001', cause } (not SerializationFailure).
- **Rule:** Q76
- **Needs the owner:** no (decided)

### V-DL-150

**58. Decided by DL-150, not yet applied: no-raw-library-call (not no-raw-throwing-call)** (decided, not yet applied; 1 sites, 0 exports)

- **Meaning:** Lint rule for raw library calls that may throw
- **Names:** `no-raw-throwing-call` (1)
- **Where:**
  - `no-raw-throwing-call`: packages/lint/src/types.ts:60 (literal)
- **Proposed:** Apply DL-150: no-raw-library-call (not no-raw-throwing-call).
- **Rule:** DL-150
- **Needs the owner:** no (decided)

## Method and limits

- **Extractor:** one TypeScript program (compiler API, `typescript` 5.9.3) over the 25 spec `.d.ts` files and one over the 8 package entries. Exports come from the checker (`getExportsOfModule`, aliases resolved), so a name re-exported by several modules is one site. Properties, methods and option fields are read from each exported declaration and, transitively, from the local types it references (an options interface that is not exported itself is still covered). String literals in those declarations and `NamedError('X')` tags are collected as literal sites.
- **Groups:** two names for one meaning and one name for two meanings come from a curated list checked against the declarations and their doc comments (each group says what was compared); the rule checks are computed: units in duration names (DL-168), abbreviation tokens (QG-14), platform globals from the TypeScript DOM and ES libs plus DOMException and Node names (DL-144), `reason` / `code` / `XxxFailure` (Q73a, Q79), single letters (DL-138), British spellings (DL-149), and every banned name of `vocabulary.json` (decided groups).
- **Not covered:** parameter names (DL-138 is enforced by `id-length`), types inferred without an annotation, doc-comment prose, the `*.examples.ts` / `*.typetest.ts` files and doc code snippets. The vocabulary check issue covers doc snippets; the background agent issue covers new and changed names.
- **Context bans:** a banned name with a `context` in `vocabulary.json` (for example `drain` only on `taskMap`) is counted only inside that context.
