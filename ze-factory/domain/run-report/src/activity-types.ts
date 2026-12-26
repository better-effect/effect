import type { HeavyJobFacts } from './heavy-jobs.ts';
import type { ReportEvent } from './events.ts';
import type { ReadyPart } from './ready-level.ts';
import type { LoopHealth } from './loop-health.ts';
import type { Split } from './run-split.ts';
import type { Span } from './spans.ts';

export interface ActivityLimits {
  readonly longRunMs: number;
  readonly freeSlotMs: number;
  readonly gateMs: number;
}
export interface ActivityInput {
  readonly events: readonly ReportEvent[];
  readonly unreadable: number;
  readonly from: number;
  readonly to: number;
  readonly limits?: ActivityLimits;
}
export interface RunRow extends Span {
  readonly runID: string;
  readonly slot: string;
  readonly issue: number | undefined;
  readonly state: string | undefined;
  readonly model: string | undefined;
  readonly outcome: string;
  readonly cause: string | undefined;
  readonly live: boolean;
  readonly totalMs: number;
  readonly split: Split;
  readonly rounds: number;
  readonly gateRounds: number;
}
export interface RunFacts {
  readonly row: RunRow;
  readonly events: readonly ReportEvent[];
  readonly jobs: readonly HeavyJobFacts[];
  readonly modelSpans: readonly Span[];
}
export interface StopRow {
  readonly at: number;
  readonly reason: string;
  readonly exit: number | undefined;
}
export interface DrainRow extends Span {
  readonly reason: string;
  readonly open: boolean;
  readonly timedOut: boolean;
}
export interface IdleRow {
  readonly reason: string;
  readonly ms: number;
}
export interface StallRoot {
  readonly issue: number;
  readonly code: string;
  readonly holds: number;
}
export interface UnblockPart {
  readonly taken: readonly { readonly issue: number; readonly holds: number }[];
  readonly left: readonly (readonly [string, number])[];
  readonly why: string | undefined;
}
export interface StallRow extends Span {
  readonly open: boolean;
  readonly maxRuns: number;
  readonly openPrs: number;
  readonly limit: number;
  readonly issues: number;
  readonly reasons: readonly (readonly [string, number])[];
  readonly rootCount: number;
  readonly roots: readonly StallRoot[];
  readonly unblock: UnblockPart;
}
export interface OwnerRow {
  readonly issue: number;
  readonly hours: number;
  readonly holds: number;
}
export interface OwnerList {
  readonly at: number;
  readonly count: number;
  readonly rows: readonly OwnerRow[];
}
export interface LaneRow {
  readonly lane: string;
  readonly jobs: number;
  readonly waitMs: number;
  readonly longestMs: number;
}
export interface GhRow {
  readonly calls: number;
  readonly kinds: readonly (readonly [string, number])[];
  readonly remaining: number | undefined;
}
export interface DirectorPart {
  readonly starts: readonly number[];
  readonly stops: readonly StopRow[];
  readonly drains: readonly DrainRow[];
  readonly slots: number;
  readonly slotMs: number;
  readonly busyMs: number;
  readonly idle: readonly IdleRow[];
  readonly lanes: readonly LaneRow[];
  readonly gh: GhRow;
  readonly ready?: ReadyPart;
  readonly loop?: LoopHealth;
}
export interface Health {
  readonly slotUse: number | undefined;
  readonly modelShare: number | undefined;
  readonly medianQueueMs: number | undefined;
  readonly claimToHandOffMs: number | undefined;
}
export interface FlowHour extends Span {
  readonly opened: number;
  readonly merged: number;
  readonly openPrs: number | undefined;
  readonly newWork: number;
  readonly missed: number;
  readonly fresh: number;
  readonly startedLeft: number;
}
export interface PrFlow {
  readonly hours: readonly FlowHour[];
  readonly newest: ReportEvent | undefined;
  readonly newestFresh: ReportEvent | undefined;
}
export interface Anomaly {
  readonly kind:
    | 'new-work-first'
    | 'fresh-work-first'
    | 'long-run'
    | 'same-failure'
    | 'gate-twice'
    | 'free-slot'
    | 'decide-unstaffed';
  readonly text: string;
}
export interface Activity {
  readonly from: number;
  readonly to: number;
  readonly events: number;
  readonly unreadable: number;
  readonly runs: readonly RunRow[];
  readonly director: DirectorPart;
  readonly stalls: readonly StallRow[];
  readonly owner: OwnerList | undefined;
  readonly health: Health;
  readonly prFlow: PrFlow;
  readonly anomalies: readonly Anomaly[];
}
