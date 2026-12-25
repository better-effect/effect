import type { HeavyJobFacts } from './heavy-jobs.ts';
import type { ReportEvent } from './events.ts';
import type { ReadyPart } from './ready-level.ts';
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
}
export interface Health {
  readonly slotUse: number | undefined;
  readonly modelShare: number | undefined;
  readonly medianQueueMs: number | undefined;
  readonly claimToHandOffMs: number | undefined;
}
export interface Anomaly {
  readonly kind: 'long-run' | 'same-failure' | 'gate-twice' | 'free-slot';
  readonly text: string;
}
export interface Activity {
  readonly from: number;
  readonly to: number;
  readonly events: number;
  readonly unreadable: number;
  readonly runs: readonly RunRow[];
  readonly director: DirectorPart;
  readonly health: Health;
  readonly anomalies: readonly Anomaly[];
}
