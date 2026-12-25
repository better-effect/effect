export { OtelReportError, SetupError } from './errors.ts';
export { amount, baseEvent, blank, EVENT_NAME, text } from './event-kit.ts';
export type { EventKind, SessionEvent, SessionKey, UsageEvent } from './events.ts';
export { attributesOf, listOf, millisOfNanos, scalarOf, serviceOf } from './otlp.ts';
export type { Attributes, LogRecord } from './otlp.ts';
export { parseLine } from './parse-line.ts';
export {
  directoryIn,
  harnessHomeOf,
  headDirectory,
  HEAD_SIZE,
  realPathOr,
  namesByFile,
  SESSION_NAME,
  sessionRootsOf,
  uniqueByRealPath,
} from './session-files.ts';
export type { RealPath, SessionDirectory, SessionFiles } from './session-files.ts';
export { withoutJsoncExtras } from './setup-jsonc.ts';
export {
  EXTRAS_END,
  EXTRAS_START,
  extrasBlock,
  extrasOf,
  hasBlockStart,
  joinedParts,
  isTableHead,
  markerProblem,
  readMarked,
  splitBlock,
  notIsolated,
  withoutExtras,
} from './marked-block.ts';
export {
  holdsToml,
  isOwned,
  parseToml,
  rewriteProblem,
  rewriteRefusal,
  rewriteToml,
  sameOwned,
  tomlAt,
  tomlText,
} from './toml-guard.ts';
export type { OwnedEntry, OwnedKey, OwnedKeys, TomlRewrite } from './toml-guard.ts';
export {
  fileIs,
  hasTool,
  holds,
  installedTarget,
  linesOf,
  mergeFile,
  mergeIfPresent,
  readDoc,
  readPrior,
  rememberAbsent,
  restoreText,
  sameText,
  step,
  stillThere,
  trimmed,
  valueOf,
  writeIfChanged,
} from './setup-files.ts';
export type { DocChange } from './setup-files.ts';
export {
  checkToml,
  lostMarkers,
  markedProblem,
  rememberBlock,
  removeBlocks,
  savedBlocks,
  wholeText,
  wholeTexts,
} from './block-homes.ts';
export type { BlockRemoval, BlockTexts, SavedTexts } from './block-homes.ts';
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
  ModelVendor,
  NestedFile,
  TokenReports,
  TraceReader,
  UsageFiles,
  UsageSource,
} from './usage.ts';
