import path from 'node:path';
import type { FAILURE_CLASSES, JOB_NAMES, WORK_STATE_NAMES } from './constants.ts';
import { HARNESS_ID_PATTERN, HOME_FILES, HOME_FOLDER, HOME_VARIABLE } from './constants.ts';
import type { CpuTimes } from './cpu-target-config.ts';
import type { Cooldown, Hold, SweepLogRecord } from './cooldown.ts';
import type { DirectorConfig } from './director-config.ts';
import type { HoldRecord } from './hold-record.ts';
import type { PlanTaskRecord } from './plan-tasks.ts';
import type { RunTiming } from './run-timing.ts';

export {
  HARNESS_ID_PATTERN,
  JOB_NAMES,
  WORK_STATE_NAMES,
  FAILURE_CLASSES,
  EXIT,
  TICK_MS,
  BEAT_EVERY_MS,
  BEAT_RETRY_MS,
  LEASE_MS,
  CHECK_LIMIT_MS,
  KILL_GRACE_MS,
  RETRY_START_EVERY_MS,
  PICK_WAIT_MS,
  ITEM_COOLDOWN_MS,
  HEAL_EVERY_MS,
  POLISH_EVERY_MS,
  TEAM_STOP_READ_EVERY_MS,
  SWEEP_LOG_WINDOW_MS,
  MAX_INPUT_ROUNDS,
  MAX_GATE_ROUNDS,
  MAX_PAUSED_ROUNDS,
  MAX_NUDGES,
  DEFAULT_BASE_REF,
  HOME_FOLDER,
  HOME_VARIABLE,
  SLOT_VARIABLE,
  NO_PUSH_URL,
  HOME_FILES,
  RUN_FILES,
  SLOT_NAME_PATTERN,
  MACHINE_PATTERN,
  PREFIX_PATTERN,
} from './constants.ts';

export type Environment = Readonly<Record<string, string | undefined>>;
export type JSONValue =
  | null
  | boolean
  | number
  | string
  | readonly JSONValue[]
  | { readonly [key: string]: JSONValue };
export type Command = readonly string[];

export type HarnessID = string;

export function isHarnessID(text: unknown): text is HarnessID {
  return typeof text === 'string' && HARNESS_ID_PATTERN.test(text);
}

export type JobName = (typeof JOB_NAMES)[number];
export type SlotRole = 'worker' | JobName;
export type WorkState = (typeof WORK_STATE_NAMES)[number];
export type RunState = WorkState | 'job';
export type SessionState = 'not-started' | 'ready' | 'cleared' | 'used' | 'needs-person' | 'lost';
export type SlotPhase = 'free' | 'claimed' | 'ordered' | 'launched' | 'running' | 'finishing';
export type ResultOutcome =
  | 'completed'
  | 'handed-off'
  | 'blocked'
  | 'paused'
  | 'failed'
  | 'needs-input';
export type Outcome = ResultOutcome | 'ownership-lost' | 'stopped';
export type RunOutcome = Exclude<Outcome, 'needs-input'>;
export type ReleaseReason = 'done' | 'handoff' | 'waiting' | 'blocked' | 'stopped';
export type MarkerReleaseReason = ReleaseReason | 'lease-expired';
export type EndReason =
  | 'drain'
  | 'now'
  | 'once'
  | 'cap'
  | 'breaker'
  | 'error'
  | 'crash'
  | 'no-slot'
  | 'self-update'
  | 'resume';
export type StopKind = 'none' | 'drain' | 'resume' | 'now';
export type LoginKind = 'subscription' | 'api-key' | 'none' | 'unknown';
export type AgentStatus = 'idle' | 'working' | 'blocked' | 'done' | 'error' | 'unknown';
export type { Independence } from './independence.ts';
export type FailureClass = (typeof FAILURE_CLASSES)[number];
export type RetryBudget = Readonly<Record<FailureClass, number>>;
export type ExitCode = 0 | 1 | 2 | 3 | 4 | 5 | 75 | 76 | 77 | 78 | 130;

const MILLISECONDS: Readonly<RegExp> = Object.freeze(/\.\d{3}Z$/u);

export function isoOf(time: number): string {
  return new Date(time).toISOString();
}

export function stampOf(time: number): string {
  return isoOf(time).replaceAll(/[-:]/gu, '').replace(MILLISECONDS, 'Z');
}

export function leaseUntilOf(time: number, lease: number): string {
  return isoOf(time + lease).replace(MILLISECONDS, 'Z');
}

export function agentIDOf(login: string, machine: string, slot: string): string {
  return `${login}/${machine}/${slot}`;
}

export function runIDOf(agentID: string, time: number): string {
  return `${agentID}@${stampOf(time)}`;
}

const RUN_ID_PATTERN: Readonly<RegExp> = Object.freeze(
  /^[A-Za-z0-9][A-Za-z0-9_-]{0,38}\/[a-z][a-z0-9-]{0,15}\/[a-z][a-z0-9_-]{0,31}@\d{8}T\d{6}Z$/u,
);

export function isRunID(text: string): boolean {
  return RUN_ID_PATTERN.test(text);
}

export function runIDOfFolder(folder: string): string | undefined {
  const names = folder.split('/').filter((name) => name !== '');
  const candidate = names.slice(-3).join('/');
  return isRunID(candidate) ? candidate : undefined;
}

export function startedAtOf(runID: string): number | undefined {
  const found = /@(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/u.exec(runID);
  if (found === null) return undefined;
  const [, year, month, day, hour, minute, second] = found.map(Number);
  return Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1, hour ?? 0, minute ?? 0, second ?? 0);
}

export function startIDOf(login: string, machine: string, time: number): string {
  return `${login}/${machine}@${stampOf(time)}`;
}

export function instanceIDOf(home: string): string {
  let first = 0xde_ad_be_ef;
  let second = 0x41_c6_ce_57;
  for (const unit of home) {
    const code = unit.codePointAt(0) ?? 0;
    first = Math.imul(first ^ code, 2_654_435_761);
    second = Math.imul(second ^ code, 1_597_334_677);
  }
  first =
    Math.imul(first ^ (first >>> 16), 2_246_822_507) ^
    Math.imul(second ^ (second >>> 13), 3_266_489_909);
  second =
    Math.imul(second ^ (second >>> 16), 2_246_822_507) ^
    Math.imul(first ^ (first >>> 13), 3_266_489_909);
  return [first, second].map((part) => (part >>> 0).toString(16).padStart(8, '0')).join('');
}

export function runFolderOf(commonDir: string, scratchFolder: string, runID: string): string {
  return path.join(commonDir, scratchFolder, ...runID.split('/'));
}

export function endedText(runID: string, at: string): string {
  return `${runID}\n${at}\n`;
}

export function homeOf(env: Environment, userHome: string): string {
  const named = env[HOME_VARIABLE];
  return named !== undefined && named.trim() !== '' ? named : path.join(userHome, HOME_FOLDER);
}

export function jobsRootOf(home: string): string {
  return path.join(home, HOME_FILES.jobs);
}

export function jobFolderOf(home: string, runID: string): string {
  return path.join(jobsRootOf(home), ...runID.split('/'));
}

export function privateRootOf(home: string): string {
  return path.join(home, HOME_FILES.runsPrivate);
}

export function privateFolderOf(home: string, runID: string): string {
  return path.join(privateRootOf(home), ...runID.split('/'));
}

export interface Caps {
  readonly only: readonly number[] | null;
  readonly maxItems: number | null;
  readonly maxItemsPerSlot: number | null;
  readonly maxMinutes: number | null;
  readonly maxPrs: number | null;
}
export interface Counters {
  readonly runs: number;
  readonly prsOpened: number;
  readonly failedAt: readonly string[];
  readonly gateFaultsInRow?: number;
  readonly environmentEnds?: readonly {
    readonly at: string;
    readonly cause: string;
    readonly issue?: number;
  }[];
  readonly gateFaultIssue?: number;
}
export interface TerminalPlace {
  readonly name: string;
  readonly address: string;
}
export interface SessionRecord {
  readonly state: SessionState;
  readonly clearedAt: string | null;
  readonly startedIn: string | null;
  readonly lastTryAt: string | null;
}
export interface WorktreeRecord {
  readonly path: string;
  readonly name: string;
  readonly branch: string | null;
  readonly detached: boolean;
  readonly scratch: boolean;
  readonly madeByThisRun: boolean;
}
export interface FinishFlags {
  readonly released: boolean;
  readonly worktreeRemoved: boolean;
  readonly tracePosted: boolean;
  readonly cleared: boolean;
}
export interface GenerateFailure {
  readonly command: string;
  readonly tree: string;
  readonly base: string;
  readonly output: string;
  readonly why: string;
  readonly count: number;
  readonly settled?: boolean;
}

export interface RunRecord {
  readonly orderDigest?: string;
  readonly plainOrderDigest?: string;
  readonly proposal?: {
    readonly head: string;
    readonly base: string;
    readonly digest: string;
    readonly verified: boolean;
    readonly commits?: number;
  };
  readonly runId: string;
  readonly issue: number;
  readonly state: RunState;
  readonly pull: number | null;
  readonly claimRef: string;
  readonly claimCommentId: number | null;
  readonly leaseUntil: string;
  readonly step: string;
  readonly head: string;
  readonly worktree: WorktreeRecord | null;
  readonly runDir: string;
  readonly entry: string | null;
  readonly promptSentAt: string | null;
  readonly promptAttempts: number;
  readonly rounds: number;
  readonly nudges: number;
  readonly gateRounds: number;
  readonly intakeRounds?: number;
  readonly infraWaits?: number;
  readonly infraSeen?: readonly string[];
  readonly progressMarks?: readonly string[];
  readonly inputRepeated?: boolean;
  readonly generateFailures?: readonly GenerateFailure[];
  readonly mainMerge?: string;
  readonly pausedRounds: number;
  readonly dialogAnswers: number;
  readonly lastActivityAt: string | null;
  readonly outcome: Outcome | null;
  readonly effectsDone: number;
  readonly finish: FinishFlags;
  readonly cause: string | null;
  readonly releaseReason: ReleaseReason | null;
  readonly phaseAt: string;
  readonly blockedSince: string | null;
  readonly screenHash: string | null;
  readonly lastWorkingAt: string | null;
  readonly unknownSince: string | null;
  readonly timing?: RunTiming;
  readonly planTasks?: PlanTaskRecord;
  readonly targetBranch?: string;
  readonly pooledAt?: string | null;
}
export interface SlotRecord {
  readonly slot: string;
  readonly agentId: string;
  readonly role: SlotRole;
  readonly harness: HarnessID;
  readonly model: string;
  readonly vendor: string;
  readonly terminal: TerminalPlace | null;
  readonly session: SessionRecord;
  readonly phase: SlotPhase;
  readonly run: RunRecord | null;
  readonly nextPickAt: string | null;
  readonly runsDone: number;
  readonly failedInRow: number;
  readonly failedCauses?: readonly string[];
  readonly repeatedCause?: string | null;
  readonly stuckInRow: number;
}
export interface DirectorState {
  readonly version: 4;
  readonly repository: string;
  readonly mainClone: string;
  readonly baseRef: string;
  readonly login: string;
  readonly machine: string;
  readonly prefix: string;
  readonly startId: string;
  readonly startedAt: string;
  readonly startSha: string;
  readonly coreId: string | null;
  readonly caps: Caps;
  readonly counters: Counters;
  readonly cooldowns: readonly Cooldown[];
  readonly hold: Hold | null;
  readonly sweepLog: SweepLogRecord;
  readonly slots: readonly SlotRecord[];
  readonly holds?: readonly HoldRecord[];
}
export interface AnswerLine {
  readonly harness: HarnessID;
  readonly model: string;
  readonly workers: number;
  readonly states?: readonly WorkState[];
}
export interface JobLine {
  readonly job: JobName;
  readonly harness: HarnessID;
  readonly model: string;
  readonly everyMinutes: number;
}
export interface JobChoice extends JobLine {
  readonly vendor: string;
}
export interface Answer {
  readonly version: 1;
  readonly login: string;
  readonly machine: string;
  readonly prefix: string;
  readonly lines: readonly AnswerLine[];
  readonly jobs: readonly JobLine[];
  readonly savedAt: string;
}
export interface Flags {
  readonly help: boolean;
  readonly setup: boolean;
  readonly dryRun: boolean;
  readonly once: boolean;
  readonly anyReviewer: boolean;
  readonly allowUnpriced: boolean;
  readonly status: boolean;
  readonly stop: 'drain' | 'resume' | 'now' | undefined;
  readonly login?: HarnessID;
  readonly dryStart?: boolean;
  readonly checkCore: boolean;
  readonly report: boolean;
  readonly cleanup: boolean;
  readonly apply: boolean;
  readonly sinceHours: number | undefined;
  readonly fromAt?: number;
  readonly toAt?: number;
  readonly json?: boolean;
  readonly otlp?: boolean;
  readonly otlpFile?: string;
  readonly otlpAll?: boolean;
  readonly otel?: boolean;
  readonly first: readonly number[];
  readonly only: readonly number[] | undefined;
  readonly states: readonly WorkState[] | undefined;
  readonly jobs: readonly JobName[];
  readonly hostCommand: readonly string[] | undefined;
  readonly placement: string | undefined;
  readonly baseRef: string;
  readonly pinnedBase?: boolean;
  readonly config: string | undefined;
  readonly maxItems: number | undefined;
  readonly maxItemsPerSlot: number | undefined;
  readonly maxMinutes: number | undefined;
  readonly maxPrs: number | undefined;
}
export interface VendorPolicy {
  readonly vendorOf: (model: string) => string | undefined;
  readonly sameVendorReviewers: readonly string[];
  readonly planReviewerOf: (authorVendor: string) => string | undefined;
  readonly unknownAuthorsAllowed?: boolean;
  readonly vendors?: readonly { readonly prefix: string; readonly vendor: string }[];
  readonly topModels?: readonly string[];
}
export interface StartReport {
  readonly telemetry: boolean;
}
export interface StartPlan {
  readonly flags: Flags;
  readonly config: DirectorConfig;
  readonly mainClone: string;
  readonly repository: string;
  readonly login: string;
  readonly core: Command;
  readonly answer: Answer;
  readonly report: StartReport;
  readonly vendorPolicy: VendorPolicy;
  readonly coreDouble: boolean;
  readonly placement: string | undefined;
  readonly pricesChecked: string;
  readonly leftOut?: readonly string[];
  readonly jobs?: readonly JobName[];
  readonly restart?: boolean;
  readonly defaultBranch?: string;
}
export interface HostInfo {
  readonly pid: number;
  readonly hostName: string;
  readonly userHome: string;
  readonly load?: () => number;
  readonly cores?: number;
  readonly freeMemory?: () => number;
  readonly cpuTimes?: () => CpuTimes;
}
export interface Limits {
  readonly lease: number;
  readonly beat: number;
  readonly silence: number;
  readonly hungTool: number;
  readonly hungModel: number;
  readonly silentRun: number;
  readonly activeRun: number;
  readonly breaker: number;
  readonly sweep: number;
  readonly watch: number;
  readonly heal: number;
  readonly polish: number;
  readonly triage: number;
  readonly itemCooldown: number;
  readonly itemFailureWindow: number;
  readonly itemFailureSkip?: boolean;
  readonly capDrain: number;
  readonly pickWait: number;
  readonly providerWait: number;
  readonly wipPlan: number | undefined;
  readonly wipCode: number | undefined;
  readonly retry: RetryBudget;
  readonly failedRuns: {
    readonly slotInRow: number;
    readonly runnerCount: number;
    readonly runnerWindowMs: number;
  };
  readonly failedPasses: number;
  readonly inputRounds: number;
  readonly gateRounds: number;
  readonly prepareStepMs: Readonly<Record<string, number>>;
  readonly prepareAttempts: number;
}
export interface TransitionRow {
  readonly key: string;
  readonly file: string;
  readonly from: readonly string[];
  readonly to: string;
  readonly event: string | undefined;
}
export interface Knowledge {
  readonly limits: Limits;
  readonly limitsText: string;
  readonly transitions: readonly TransitionRow[];
  readonly markerTexts: ReadonlyMap<string, string>;
  readonly missing: readonly string[];
}
