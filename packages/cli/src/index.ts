export { COMMANDS, USAGE, main } from './main.ts';
export { EXIT_PRIORITY, ExitCode } from './exit-codes.ts';
export { nodeExec, nodeFs, nodeGit, nodeIo } from './node-host.ts';
export type { Exec, ExecOptions, ExecResult, Fs, Git, Io } from './ports.ts';
export { DEFAULT_MAX_PASSES } from './codemod-rules.ts';
export type { CodemodWriteError } from './codemod-rules.ts';
export { DEFAULT_CODEMOD_FORMAT, runCodemod } from './codemod.ts';
export type { CodemodFormat, CodemodOptions, CodemodResult } from './codemod.ts';
export { TEMPLATES, generateModules } from './generate.ts';
export type { Template } from './generate.ts';
export { buildGraph, compose, findEntries } from './compose.ts';
export type {
  ComposeFallback,
  ComposeResult,
  EntryKind,
  EntryPoint,
  FactoryGraph,
  FactoryNode,
} from './compose.ts';
export { RELEASE_VERSIONS, applyDependencies, planDependencies } from './deps.ts';
export type { DepSource, DependencyOutcome, DependencyPlan, UsedImport } from './deps-types.ts';
export { MAX_REPAIR_ROUNDS, parseTscOutput, repairLoop } from './repair.ts';
export type { RepairResult } from './repair.ts';
export type { Ports } from './ports.ts';
export type {
  CheckFinding,
  CheckPreset,
  CheckResult,
  DependencyChange,
  GeneratedFile,
  GeneratedModuleId,
  ImportExtension,
  ImportStyle,
  ProjectInfo,
  SiteDraft,
  TsDiagnostic,
} from './types.ts';
export { PROBE_SUFFIX, check, formatFinding, parseCheckArgs, runCheckCommand } from './check.ts';
export type { CheckCommandOutcome, CheckOptions, ParsedCheckArgs } from './check.ts';
export { REPORT_DIR, UNKNOWN_GROUP } from './report-model.ts';
export { buildReport, renderMarkdown, validateReport, writeReport } from './report.ts';
export type {
  Confidence,
  DependencyRecord,
  FileRecord,
  MappingRow,
  MigrationReport,
  MissingOptionCounts,
  OptionCallName,
  ReportParts,
  SiteInput,
  SiteOutcome,
  SiteRecord,
  TargetKind,
} from './report-model.ts';
export { BenchError } from './bench/types.ts';
export type { Worktree } from './bench/types.ts';
export { assertionsUnchanged, compareTests, runTests } from './bench/tests.ts';
export type {
  AssertionChange,
  AssertionDiff,
  RunnerName,
  TestCase,
  TestComparison,
  TestDifference,
  TestRun,
  TestStatus,
} from './bench/tests.ts';
export {
  BROTLI_QUALITY,
  GZIP_LEVEL,
  brotliSize,
  gzipSize,
  measureBundles,
  readEntries,
} from './bench/bundle.ts';
export type { BundleSize, BundleSizes, EntryMap } from './bench/bundle.ts';
export { measureWorkersBundle } from './bench/workers.ts';
export type { WorkersBundle, WorkersSizes } from './bench/workers.ts';
export { MAX_RERUNS, NOISE_CV, series } from './bench/stats.ts';
export type { Series } from './bench/stats.ts';
export { measureTypecheck, parseExtendedDiagnostics } from './bench/typecheck.ts';
export type { TypecheckSeries, TypecheckStats } from './bench/typecheck.ts';
export { runInvocations } from './bench/driver.ts';
export type { DrivePlan, DriveResult, Invoke } from './bench/driver.ts';
export { UPSTREAM_LATENCY, startFakeUpstreams } from './bench/fakes-http.ts';
export type { FakeUpstreams } from './bench/fakes-http.ts';
export { RUNTIME_DEFAULTS, coldStart, measureRuntime } from './bench/runtime.ts';
export type {
  RuntimeEntry,
  RuntimeFixture,
  RuntimeOptions,
  RuntimeSeries,
} from './bench/runtime.ts';
export type {
  BenchComparison,
  BenchFailure,
  BenchSide,
  BenchTask,
  ProjectBenches,
} from './bench/project-benches.ts';
export { LOCKFILE_NAMES, preflight, satisfiesRange } from './preflight.ts';
export type { PreflightOptions, PreflightResult } from './preflight.ts';
export { DEFAULT_HARNESS_RUNS, GATE_LIMITS, runHarness } from './harness.ts';
export type {
  GateMiss,
  HarnessMeasures,
  HarnessOptions,
  HarnessResult,
  MachineInfo,
} from './harness.ts';
export { parseUpgradeArgs } from './upgrade/args.ts';
export { CLI_VERSION, exitCodeOf } from './upgrade/run.ts';
export { DEFAULT_STAGES, MAPPINGS_HASH_UNAVAILABLE, upgrade } from './upgrade.ts';
export type {
  ParsedUpgradeArgs,
  AirlockTransientSemantics,
  TimeoutSemantics,
  UpgradeOptions,
  UpgradeRecord,
  UpgradeStages,
} from './upgrade.ts';
export { UNMAPPED_GROUP, resolveSite } from './report-sites.ts';
export type { DraftFate, GeneratedNameRow, ResolvedSite } from './report-sites.ts';
export { MIGRATION_DEFAULTS } from './polish.ts';
export { batchOf, execPolishGit, fenceCheck, runPolish } from './polish.ts';
export type {
  FenceReport,
  FileChange,
  HarnessName,
  PolishBatch,
  PolishDeps,
  PolishGit,
  PolishHarness,
  PolishOptions,
  PolishOutcome,
  PolishRequest,
  PolishResult,
  PolishRound,
  TestRewrite,
} from './polish.ts';
export {
  HARNESS_ORDER,
  HARNESS_PROGRAM,
  detectHarness,
  launcherFor,
  resolveHarness,
} from './polish/launchers.ts';
export type { DetectEnv, HarnessChoice } from './polish/launchers.ts';
