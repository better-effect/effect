export { OtelReportError } from './errors.ts';
export { baseEvent } from '@better-effect/zf-harness-contract/otel';
export { harnessOf, sessionEventOf } from './events.ts';
export { parseFlags, textFlag } from './flags.ts';
export type { FlagKinds, FlagValues } from './flags.ts';
export type {
  EventKind,
  Limits,
  ProcessFileRead,
  ReadHow,
  SessionCounts,
  SessionEvent,
  SessionKey,
  SessionState,
  SessionTelemetry,
  SlowSplit,
  SlowTool,
  UsageEvent,
  Verdict,
  WorkerRow,
} from './model.ts';
export { attributesOf, logRecordsOf } from './otlp.ts';
export type { Attributes, LogRecord } from './otlp.ts';
export {
  DEFAULT_WINDOW,
  EXIT_FAILURE,
  EXIT_PASS,
  EXIT_USAGE,
  USAGE,
  defaultDirectory,
  main,
  parseOptions,
  report,
  textOf,
} from './otel-report.ts';
export type { Options, RecordTap, Report } from './otel-report.ts';
export { processFilesIn, readsOf } from './reads.ts';
export {
  ageText,
  columnsText,
  detailOf,
  isShown,
  limitNameOf,
  shownSessions,
  slowText,
  stateText,
  tableOf,
  verdictText,
} from './render.ts';
export { DEFAULT_LIMITS, sessionFolder, slotOf, verdictOf } from './sessions.ts';
export type { SessionFolder } from './sessions.ts';
export { defaultProcessRoot } from './airlocks/process-root.ts';
export { SETUP_SYSTEM } from './airlocks/setup-system.ts';
export { USAGE_FILES } from './airlocks/usage-files.ts';
export { setupOtel } from './setup-otel.ts';
export type { SetupOrder } from './setup-otel.ts';
export { t3Observed, t3TargetFor, t3Want } from './setup-t3.ts';
export { serveScan } from './airlocks/scan-worker.ts';
export { compareReads, entryTaskOf, fileCounts, hasDeviation, withComparison } from './compare.ts';
export type { FileCount } from './compare.ts';
export { comparisonLines, comparisonSummary } from './compare-render.ts';
export {
  allowedFrom,
  branchFiles,
  expectedPath,
  kindOf,
  nextFiles,
  sharedFiles,
  stepFiles,
} from './expected-path.ts';
export type { ExpectedPath, PathNode, PathNodeKind } from './expected-path.ts';
export type { BranchDeviation, OrderDeviation, ReadComparison } from './model.ts';
export { harnessSources } from './sources.ts';
export type { EventSource } from './sources.ts';
export { serverLine, serverSpansOf, stallOf } from './server.ts';
export type { ServerSpan, ServerTelemetry } from './server.ts';
export { serverReport, serverRow } from './server-report.ts';
export {
  SLOWEST_SPANS,
  sessionSpansOf,
  slowestSpans,
  spanLines,
  t3Text,
  toolSpansIn,
} from './slow.ts';
export type { SlowExtras, SlowSpan, StallMark } from './slow.ts';
export {
  logUsageMarks,
  mergedUsage,
  traceUsageEvents,
  traceUsageMarks,
  usageEvents,
  usageMarks,
  usageOfLine,
  usageOfRecord,
} from './usage.ts';
export { logMarks } from './scan-lines.ts';
export { vendorOf, vendorOfModel, vendorRows, vendorTable } from './vendors.ts';
export type { VendorRow } from './vendors.ts';
export { scanInThreads } from './scan-pool.ts';
export { entriesOfWorkerData, workerDataOf } from './lean-wire.ts';
export type { ScanWorkerData } from './lean-wire.ts';
export type { ScanRun } from './scan-pool.ts';
export { leanScan } from './lean-scan.ts';
export { scanFile } from './airlocks/scan-file.ts';
export type {
  LeanScan,
  PromptLine,
  ScanFile,
  ScanHarnesses,
  ScanJob,
  ScanKind,
} from './lean-model.ts';
export {
  MIN_WINDOW_MINUTES,
  TELEMETRY_TIMEOUT_MS,
  otelArgs,
  otelEntry,
  readTelemetry,
  rowsOf,
  telemetryReader,
  usageOf,
  windowOf,
} from './director-reader.ts';
export type { TelemetryInput } from './director-reader.ts';
export { pathsOf } from './setup-context.ts';
export type { Setup } from './setup-context.ts';
