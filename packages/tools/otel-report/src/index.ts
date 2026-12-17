export { OtelReportError } from './errors.ts';
export { baseEvent, harnessOf, sessionEventOf } from './events.ts';
export { parseFlags, textFlag } from './flags.ts';
export type { FlagKinds, FlagValues } from './flags.ts';
export { grokEvents, timeOfUpdate } from './grok.ts';
export type {
  EventKind,
  Harness,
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
  Verdict,
  WorkerRow,
} from './model.ts';
export { messagesQuery, opencodeEvents, partsQuery } from './opencode.ts';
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
export { grokSource, harnessSources, opencodeSource } from './sources.ts';
export type { EventSource } from './sources.ts';
export { serverLine, serverSpansOf, stallOf } from './server.ts';
export type { ServerSpan, ServerTelemetry } from './server.ts';
export { serverReport, serverRow } from './server-report.ts';
export {
  OPENCODE_SERVICE,
  SLOWEST_SPANS,
  sessionSpansOf,
  slowestSpans,
  spanLines,
  t3Text,
  toolSpansIn,
} from './slow.ts';
export type { SlowExtras, SlowSpan, StallMark } from './slow.ts';
export { mergedUsage, traceUsageEvents, usageEvents, usageOfLine, usageOfRecord } from './usage.ts';
export type { UsageEvent } from './usage.ts';
export { vendorOf, vendorRows, vendorTable } from './vendors.ts';
export type { VendorRow } from './vendors.ts';
export { scanInThreads } from './airlocks/scan-pool.ts';
export type { ScanRun } from './airlocks/scan-pool.ts';
export { leanScan } from './lean-scan.ts';
export { scanFile } from './airlocks/scan-file.ts';
export type { LeanScan, PromptLine, ScanFile, ScanJob, ScanKind } from './lean-model.ts';
