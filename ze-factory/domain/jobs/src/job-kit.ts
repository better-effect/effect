import type { Op } from '@better-effect/kernel';
import type {
  FailureClass,
  Usage,
  GitError,
  HoldPolicy,
  RunRecord,
  StateError,
  JobName,
  SlotRecord,
} from '@better-effect/zf-model';
import type { LeaseMemory, LeasePorts } from './job-lease.ts';
import type { IntakePorts } from './job-intake.ts';
import type { JobOrderPorts } from './job-order.ts';
import type {
  DialogOutcome,
  Line,
  LaunchCause,
  SendOutcome,
  EndOutcome,
} from '@better-effect/zf-sessions';
import { MINUTE_MS, leaseUntilOf, ownValue, startedAtOf } from '@better-effect/zf-model';
import { DEFAULT_JOB_MINUTES } from '@better-effect/zf-job-contract';
import type { JobPlugin, JobSetup, JobSignals } from '@better-effect/zf-job-contract';
import type { BoardSource } from '@better-effect/zf-ports';
import type { SessionHost } from '@better-effect/zf-session-host-contract';

export const MIN_PASS_MS = 1_800_000;
export const DRAIN_PASS_MS = 1_800_000;
export const BLOCKED_PASS_MS = 600_000;
export const MAX_JOB_NUDGES = 1;
export const RESULT_PROBLEMS_FILE = 'result-problems.md';
export const JOB_FAILED_LIMIT = 3;
export const PASS_FACTOR = 3;
export const MAX_INTERVAL_MINUTES = 1440;

export type PassView =
  | { readonly kind: 'working' | 'blocked' | 'turn-ended' | 'lost' }
  | { readonly kind: 'stuck'; readonly why: string };
export type PassCause =
  | LaunchCause
  | 'no-result'
  | 'bad-result'
  | 'pass-too-long'
  | 'stuck'
  | 'stand-on-main'
  | 'lease-lost'
  | 'lease-unknown'
  | 'stopped'
  | 'retired'
  | 'resume'
  | 'read-failed'
  | 'state-failed'
  | 'code-fault'
  | FailureClass;
export type PassOutcome = 'completed' | 'failed';
export interface JobIntervals {
  readonly minutes: Readonly<Record<string, number>>;
  readonly missing: readonly JobName[];
}
export type PassFacts = Pick<JobSetup, 'repository' | 'limitsText' | 'config' | 'flags'>;
export interface JobPorts extends LeasePorts, Omit<JobOrderPorts, 'tracker'> {
  readonly core: SessionHost;
  readonly intake: IntakePorts;
  readonly board?: BoardSource['board'];
  readonly facts?: PassFacts;
  readonly signals?: JobSignals;
  readonly plugins: readonly JobPlugin[];
  readonly intervals: JobIntervals;
  readonly parkPolicy: HoldPolicy;
  readonly failedPasses: number;
  readonly send: (input: {
    readonly slot: string;
    readonly line: Extract<Line, { readonly line: string }>;
    readonly file: string;
  }) => Op<SendOutcome, StateError>;
  readonly nudge: (input: {
    readonly slot: string;
    readonly runId: string;
    readonly nudge: number;
    readonly resultFile: string;
    readonly problemsFile?: string;
  }) => Op<SendOutcome, StateError>;
  readonly observe: (slot: string) => Op<PassView, StateError>;
  readonly answerDialog?: (input: { readonly slot: string }) => Op<DialogOutcome, StateError>;
  readonly clear: (slot: string, proofText: string) => Op<EndOutcome, StateError>;
  readonly usageOf: (input: JobUsageInput) => Op<Usage>;
  readonly tracePosted: (trace: PostedTrace) => Op<void>;
  readonly standOnBase: () => Op<string, GitError>;
  readonly unblock?: UnblockPolicy;
}
export interface UnblockPolicy {
  readonly perPass: number;
  readonly stalledAt: () => number | undefined;
}
export interface UnblockMemory {
  doneAt: number | undefined;
  saidAt: number | undefined;
  retryAt: number;
}
export interface JobUsageInput {
  readonly slot: string;
  readonly run: RunRecord;
  readonly endedAt: number;
}
export interface PostedTrace {
  readonly slot: string;
  readonly runId: string;
  readonly commentId: number;
  readonly endedAt: number;
  readonly usage: Usage;
  readonly read: () => Op<Usage>;
  readonly rebuild: (usage: Usage) => string;
}
export interface JobTraceFacts {
  readonly record: SlotRecord;
  readonly run: RunRecord;
  readonly input: Pick<EndInput, 'outcome' | 'cause'>;
  readonly now: number;
}
export interface NewestPass {
  readonly facts: JobTraceFacts;
  readonly usage: Usage;
}
export interface JobTraceState {
  commentId: number | undefined;
  count: number;
  tokens: number;
  cost: number;
  readonly tokensUnknown: Set<string>;
  readonly costUnknown: Set<string>;
  newest: NewestPass | undefined;
}
export interface OwedTrace {
  readonly facts: JobTraceFacts;
  readonly usage: Usage;
}
export interface JobMemory {
  readonly lease: LeaseMemory;
  readonly running: Set<string>;
  readonly traces: Map<string, JobTraceState>;
  readonly owed: Map<string, OwedTrace>;
  readonly blocked: Map<string, number>;
  readonly unblock: UnblockMemory;
}
export interface EndInput {
  readonly slot: string;
  readonly memory: JobMemory;
  readonly outcome: PassOutcome;
  readonly cause: PassCause | undefined;
  readonly summary: string;
  readonly note: string;
}

export function isJobSlot(slot: SlotRecord): boolean {
  return slot.role !== 'worker';
}

export function holdsLease(slot: SlotRecord, now: number): boolean {
  return slot.run?.state === 'job' && Date.parse(slot.run.leaseUntil) > now;
}

export function passStartOf(runID: string): number | undefined {
  return startedAtOf(runID);
}

export function minutesOf({ minutes }: JobIntervals, job: JobName): number {
  return ownValue(minutes, job) ?? DEFAULT_JOB_MINUTES;
}

export function passLimitMs(minutes: number): number {
  return Math.max(PASS_FACTOR * minutes * MINUTE_MS, MIN_PASS_MS);
}

export function nextPickAfter(start: number, minutes: number): string {
  return leaseUntilOf(start, minutes * MINUTE_MS);
}

export function recordOf(ports: JobPorts, slot: string): SlotRecord | undefined {
  return ports.state.get().slots.find((record) => record.slot === slot);
}

export function orderFileOf(runDir: string): string {
  return `${runDir}/job-order.md`;
}
