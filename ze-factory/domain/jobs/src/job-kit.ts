import type { Op } from '@better-effect/kernel';
import type { Usage } from '@better-effect/zf-model/internal/documents.ts';
import type { GitError, StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { LeaseMemory, LeasePorts } from './job-lease.ts';
import type { JobOrderPorts } from './job-order.ts';
import type { Line } from '@better-effect/zf-sessions/internal/launch-lines.ts';
import { leaseUntilOf, startedAtOf } from '@better-effect/zf-model/internal/model.ts';
import type { JobName, SlotRecord } from '@better-effect/zf-model/internal/model.ts';
import type { CorePort } from '@better-effect/zf-session-host-contract/internal/session-host.ts';
import type { LaunchCause, SendOutcome } from '@better-effect/zf-sessions/internal/launch-types.ts';
import type { ClearOutcome } from '@better-effect/zf-sessions/internal/session-types.ts';

export const MINUTE_MS = 60_000;
export const MIN_PASS_MS = 1_800_000;
export const DRAIN_PASS_MS = 1_800_000;
export const MAX_JOB_NUDGES = 1;
export const JOB_FAILED_LIMIT = 3;
export const JOB_CONCURRENCY = 4;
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
  | 'retired';
export type PassOutcome = 'completed' | 'failed';
export interface JobIntervals {
  readonly minutes: Readonly<Record<JobName, number>>;
  readonly missing: readonly JobName[];
}
export interface JobPorts extends LeasePorts, JobOrderPorts {
  readonly core: CorePort;
  readonly intervals: JobIntervals;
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
  }) => Op<SendOutcome, StateError>;
  readonly observe: (slot: string) => Op<PassView, StateError>;
  readonly clear: (slot: string, proofText: string) => Op<ClearOutcome, StateError>;
  readonly usageOf: (slot: string, startedAt: number) => Op<Usage>;
  readonly standOnBase: () => Op<string, GitError>;
}
export interface JobMemory {
  readonly lease: LeaseMemory;
  readonly running: Set<string>;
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

export function passStartOf(runID: string): number | undefined {
  return startedAtOf(runID);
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
