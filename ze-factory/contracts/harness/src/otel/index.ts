export { OtelReportError, SetupError } from './errors.ts';
export { amount, baseEvent, blank, EVENT_NAME, text } from './event-kit.ts';
export type { EventKind, SessionEvent, SessionKey, UsageEvent } from './events.ts';
export { attributesOf, listOf, millisOfNanos, scalarOf, serviceOf } from './otlp.ts';
export type { Attributes, LogRecord } from './otlp.ts';
export { parseLine } from './parse-line.ts';
export { withoutJsoncExtras } from './setup-jsonc.ts';
export {
  fileIs,
  hasTool,
  holds,
  installedTarget,
  linesOf,
  mergeFile,
  mergeIfPresent,
  readDoc,
  rememberAbsent,
  restoreText,
  sameText,
  step,
  trimmed,
  valueOf,
  writeIfChanged,
} from './setup-files.ts';
export type { DocChange } from './setup-files.ts';
export {
  envHas,
  envSet,
  envUnset,
  nestedHas,
  nestedSet,
  nestedUnset,
  priorHomeOf,
  priorOf,
  t3Missing,
  t3Set,
  t3Unset,
} from './setup-merges.ts';
export type { Before, Doc, Prior, PriorHome, Provider, T3Want, Vars } from './setup-merges.ts';
export {
  collectorConfig,
  DEFAULT_MIN_SPAN_NANOS,
  GRPC,
  GROK_ENV,
  HTTP,
  LABEL,
  launchdPlist,
  OPENCODE_ENV,
  OTELCOL_SHA256,
  OTELCOL_VERSION,
  RELEASES,
  selfTestBody,
  SETUP_USAGE,
  systemdUnit,
  SYSTEMD_UNIT,
  T3_OBSERVED,
  T3_WANT,
} from './setup-texts.ts';
export { PRIVATE_FILE, SetupReport } from './target.ts';
export type {
  Answer,
  Env,
  FileState,
  OtelPaths,
  OtelSetup,
  OtelTarget,
  Settings,
  SetupSystem,
} from './target.ts';
export { HOME_VARIABLE, NO_QUIRKS } from './usage.ts';
export type {
  HarnessQuirks,
  HarnessTelemetry,
  LogReader,
  NestedFile,
  TraceReader,
  UsageFiles,
  UsageSource,
} from './usage.ts';
export { MODEL_VENDORS, vendorOfModel } from './vendors.ts';
