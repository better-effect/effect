export { runDirector } from './loop.ts';
export type { DirectorEnd, LoopContext, LoopDeps, LoopMemory } from './loop.ts';

export { stepsOf, DOUBLE_MODEL_PROOF } from './wiring.ts';
export { runDryRun } from './dry-run.ts';
export type { WiringContext } from './loop-context.ts';
export { slotTask } from './loop-slot.ts';
export { routeFinish } from './loop-finish.ts';
export { capsOf, startStateOf } from './loop-start.ts';

export { contribute, USAGE } from './cli.ts';
export { parseFlags } from './flags.ts';
export { runChecks, firstStop } from './checks.ts';
export { readOrAsk } from './choose.ts';
export { confirm, summaryLines, jobSummaryLines } from './summary.ts';
export { askJobs } from './choose-jobs.ts';
export { tickJobs, dueJobs, runJob, jobIntervals, jobMemory, isJobSlot } from './jobs.ts';
export { jobSlotsOf } from './slots.ts';
export { releaseJobLeases } from './stop.ts';
export { jobSessionEnv, jobUnset } from './session-env.ts';
export { leaseMemory } from './job-lease.ts';
export { jobPortsOf, tickJobsOf } from './wiring-jobs.ts';
export { HARNESSES, harnessRegistry } from './harness/index.ts';
export { harnessContractCases } from './harness/testkit.ts';
export type { KitCase, KitFixtures, KitLogin, KitOutput, KitOutputs } from './harness/testkit.ts';
export { fakeHarness, FAKE_HARNESS_IDS, FAKE_VERSION } from './harness/fake.ts';
export type { FakeHarnessID, FakeSeed } from './harness/fake.ts';
export type {
  DeniedVariables,
  Dialog,
  HarnessFactory,
  HarnessHost,
  HarnessPlugin,
  HarnessStartInput,
  ModelProof,
} from './harness/contract.ts';
export { policyOf, mayChoose } from './models-policy.ts';

export { prepareOrder, writeFollowUp, followUpOf, nextFollowUpIndex } from './work-order.ts';
export { standOnBase } from './base-stand.ts';
export { serialLock } from './serial-lock.ts';
export { prepareWorktree } from './prepare.ts';
export { makeWorktree } from './worktree.ts';
export { scratchPlan } from './worktree-plan.ts';
export { parseWorkOrder } from './work-order-schema.ts';
export { decideCommentFiles } from './inputs.ts';
export { watchSlot } from './watch-slot.ts';
export { answerRequests } from './input-requests.ts';
export { readTelemetry, usageOf, otelEntry } from './telemetry.ts';
export { finishRun } from './finish.ts';
export { readResult } from './result.ts';
export { parseTransitions } from './transition-docs.ts';
export { releaseClaim } from './finish-release.ts';
export { afterRun } from './finish-state.ts';
export { traceBody } from './finish-trace.ts';

export { stateCell, patchSlot } from './state-cell.ts';
export type { StateCell } from './state-cell.ts';

export { execOf } from './airlocks/exec.ts';
export { directorFiles } from './airlocks/files.ts';
export { terminalPrompter } from './airlocks/terminal.ts';
export { listenSignals } from './airlocks/signals.ts';
export { corePort } from './airlocks/core.ts';
export { CORE_FIELDS, CORE_METHODS } from './airlocks/core-decode.ts';
export { trackerPort } from './airlocks/tracker.ts';
export { gitPort, mainCloneOf } from './airlocks/git.ts';

export { limitOf, limitsOf, retryBudgets } from './limits.ts';
export { withBudget, withReadBack } from './retry-budget.ts';
export { makeLog } from './log.ts';
export { knowledgeOf } from './knowledge.ts';

export {
  claimLine,
  endLine,
  holderOf,
  jobLeaseLine,
  markerTextsOf,
  newestOf,
  parseEndLine,
  parseJobLease,
  parseMarker,
  parseStartLine,
  releasedLine,
  sortRef,
  startLine,
  stopOrderIn,
  traceText,
} from './markers.ts';

export type {
  ClaimFields,
  ClaimMarker,
  EndLineFields,
  JobLeaseFields,
  MarkerComment,
  ParsedMarker,
  RefSort,
  ReleasedFields,
  ReleasedMarker,
  SlotSuffix,
  StartLineFields,
  StartSlot,
  TraceFields,
  TraceMarker,
} from './markers.ts';

export { checkSchema } from './json-schema.ts';
export {
  ANSWER_SCHEMA,
  isAnswer,
  isDirectorState,
  STATE_SCHEMA,
  stateProblems,
} from './state-schema.ts';
export {
  isJobResult,
  isWorkOrder,
  JOB_RESULT_SCHEMA,
  WORK_ORDER_SCHEMA,
  workOrderProblems,
} from './order-schema.ts';
export { isResultFile, RESULT_SCHEMA, resultProblems } from './result-schema.ts';

export {
  CheckFailed,
  Declined,
  DirectorRunning,
  EffectRefused,
  ExecError,
  exitCodeOf,
  failLine,
  GateFailed,
  GitError,
  CORE_CODES,
  CoreError,
  OwnershipLost,
  PromptError,
  ResultInvalid,
  StateError,
  TrackerError,
  UsageError,
} from './errors.ts';

export type { DirectorFailure } from './errors.ts';

export {
  agentIDOf,
  homeOf,
  isoOf,
  leaseUntilOf,
  runFolderOf,
  runIDOf,
  stampOf,
  startIDOf,
} from './model.ts';

export type {
  AgentStatus,
  Answer,
  AnswerLine,
  Caps,
  Command,
  Cooldown,
  Counters,
  DirectorConfig,
  DirectorState,
  EndReason,
  Environment,
  ExitCode,
  FailureClass,
  FinishFlags,
  Flags,
  HarnessID,
  TerminalPlace,
  Hold,
  HoldBy,
  HostInfo,
  Independence,
  JobLine,
  JobName,
  JSONValue,
  Knowledge,
  Limits,
  LoginKind,
  MarkerReleaseReason,
  Outcome,
  ReleaseReason,
  ResultOutcome,
  RetryBudget,
  RunOutcome,
  RunRecord,
  RunState,
  SessionRecord,
  SessionState,
  SlotPhase,
  SlotRecord,
  SlotRole,
  StartPlan,
  StartReport,
  StopKind,
  SweepLogRecord,
  TransitionRow,
  VendorPolicy,
  WorkState,
  WorktreeRecord,
} from './model.ts';

export type {
  Continuation,
  EffectKind,
  EntryKind,
  IssueRef,
  IssueSnapshot,
  IssueTarget,
  ItemSnapshot,
  JobResult,
  NewestMarker,
  OffPath,
  OrderBlocker,
  OrderEntry,
  OrderFacts,
  OrderInput,
  OrderPull,
  OrderWorktree,
  PullCheck,
  PullSnapshot,
  QueueEvent,
  QueueState,
  ResultEffect,
  ResultFile,
  ResultRequest,
  TelemetryRow,
  TrackerComment,
  TrackerReview,
  Usage,
  WorkOrder,
} from './documents.ts';

export type {
  Agent,
  AnswerFile,
  DirectorFiles,
  Exec,
  ExecInput,
  ExecOutput,
  GitPort,
  CorePort,
  LocalBranch,
  Log,
  LogEvent,
  MergeMode,
  NewIssue,
  ProcessEntry,
  Prompter,
  RunFolderPort,
  SignalPort,
  Signals,
  StateStore,
  StopFilePort,
  TrackerPort,
  WorktreeAdd,
  WorktreeEntry,
} from './ports.ts';

export type {
  BeatEnd,
  BeatHandle,
  BeatResult,
  Claimed,
  ClaimTick,
  RecoverAction,
} from './claim-types.ts';
export type { FollowUp } from './follow-up-write.ts';
export type { TransitionsRead } from './knowledge.ts';
export type {
  DialogOutcome,
  LaunchCause,
  Ownership,
  SendInput,
  SendOutcome,
} from './launch-types.ts';
export type { NoModelResult } from './route.ts';
export type {
  ClearInput,
  ClearOutcome,
  EnsureInput,
  EnsureReport,
  SlotReport,
  StartResult,
} from './session-types.ts';
export type { EndLineInput, EndLineResult } from './sweep-lines.ts';
export type {
  Abortable,
  EndReport,
  FinishCause,
  FinishInput,
  FinishOutcome,
  FinishRequest,
  FinishResult,
  LiveClaim,
  OrderOutcome,
  Answered,
  RunControls,
  RunSummary,
  Steps,
  StopKindInput,
  StopNowReport,
  StopSignal,
  WatchMemory,
  WatchOutcome,
} from './steps.ts';
