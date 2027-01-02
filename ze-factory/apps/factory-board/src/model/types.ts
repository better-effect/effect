import type { ReviewAnalytics } from './review-analytics.ts';
import type { CapReading } from '@better-effect/zf-process-rules';
import type { ParsedMarker } from '@better-effect/zf-process-rules';
import type { JobName, RunOutcome } from '@better-effect/zf-model';

export interface Flow {
  readonly opened: number;
  readonly closed: number;
  readonly p3: number;
  readonly oldest: string | undefined;
  readonly since: string;
  readonly completed: readonly number[];
  readonly totalCompleted: number;
}
export interface BoardComment {
  readonly provenance?: { readonly login: string; readonly association: string };
  readonly trusted?: boolean;
  readonly id: number;
  readonly issue: number;
  readonly author: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly url: string;
  readonly body: string;
}

export interface MarkedComment {
  readonly comment: BoardComment;
  readonly marker: ParsedMarker;
}

export interface IssueFacts {
  readonly number: number;
  readonly title: string;
  readonly labels: readonly string[];
}

export type CheckState = 'passed' | 'failed' | 'running';

export interface PullFacts {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly author: string;
  readonly draft: boolean;
  readonly labels: readonly string[];
  readonly headSHA: string;
  readonly updatedAt: string;
  readonly body: string;
  readonly closing: readonly IssueFacts[];
  readonly checks: readonly { readonly name: string; readonly state: CheckState }[];
  readonly verdict: string | undefined;
}

export interface BoardInput {
  readonly truncated?: boolean;
  readonly flow?: Flow;
  readonly comments: readonly BoardComment[];
  readonly pulls: readonly PullFacts[];
  readonly issues: readonly IssueFacts[];
  readonly sweepLog: number;
  readonly questionsWaiting: number | undefined;
  readonly pullsTotal?: number;
  readonly now: number;
}

export type RunnerStatus = 'RUNS' | 'NO STOP LINE' | 'STOPPED' | 'NO START LINE';
export type SlotStatus = 'WORKS' | 'EXPIRED' | 'IDLE' | 'NOT STARTED' | 'JOB' | 'STOPPED';

export interface SlotRow {
  readonly slot: string;
  readonly agentID: string;
  readonly harness: string;
  readonly model: string;
  readonly status: SlotStatus;
  readonly issue?: number;
  readonly title?: string;
  readonly outcome?: string;
  readonly stage?: string;
  readonly step?: string;
  readonly head?: string;
  readonly leaseUntil?: string;
  readonly runStartedAt?: number;
  readonly note?: string;
  readonly markerURL?: string;
  readonly lastAt?: string;
}

export interface RunnerStop {
  readonly cap?: CapReading;
  readonly reason: string;
  readonly at: string;
  readonly runs: number;
  readonly outcomes: string;
}

export interface RunnerCard {
  readonly login: string;
  readonly machine: string | undefined;
  readonly status: RunnerStatus;
  readonly startID?: string;
  readonly prefix?: string;
  readonly startedAt?: string;
  readonly lastSign?: string;
  readonly stop?: RunnerStop;
  readonly rows: readonly SlotRow[];
}

export interface JobRow {
  readonly job: JobName;
  readonly holder?: string;
  readonly model?: string;
  readonly vendor?: string;
  readonly leaseUntil?: string;
  readonly run?: string;
  readonly lastLease?: string;
  readonly url?: string;
}

export type LabelMatch = 'ok' | 'missing' | 'differs';

export interface PullRow {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly author: string;
  readonly draft: boolean;
  readonly issue?: number;
  readonly stage: string;
  readonly extra: readonly string[];
  readonly prLabel: LabelMatch;
  readonly checks: string;
  readonly verdict: string;
  readonly heldBy?: string;
  readonly updatedAt: string;
  readonly failedChecks?: number;
  readonly prStage?: string;
  readonly markerAt?: string;
}

export interface TotalsRow {
  readonly login: string;
  readonly machine: string;
  readonly runs: number;
  readonly outcomes: Readonly<Record<RunOutcome, number>>;
  readonly offPath: number;
  readonly tokens: number;
  readonly cost: number;
  readonly unknown: number;
  readonly models: readonly (readonly [string, number])[];
}

export interface RunnerStops {
  readonly runner: string;
  readonly reasons: readonly (readonly [string, number])[];
}

export interface DayTotals {
  readonly rows: readonly TotalsRow[];
  readonly byModel: readonly (readonly [string, number])[];
  readonly stops: readonly RunnerStops[];
}

export type BoardEventKind = 'CLAIM' | 'RELEASED' | 'TRACE' | 'CONTRIBUTE START' | 'CONTRIBUTE END';

export interface BoardEvent {
  readonly at: string;
  readonly author: string;
  readonly worker: string;
  readonly kind: BoardEventKind;
  readonly issue: number;
  readonly fields: string;
  readonly url: string;
}

export interface BoardHead {
  readonly runnersLive: number;
  readonly slotsWork: number;
  readonly slotsIdle: number;
  readonly slotsExpired: number;
  readonly openPulls: number | undefined;
  readonly questionsWaiting: number | undefined;
  readonly skipped: number;
  readonly firstSkippedURL: string | undefined;
}

export interface RunTrace {
  readonly at: number;
  readonly url: string;
  readonly outcome: RunOutcome;
  readonly offPath: number;
  readonly tokens: number | 'unknown';
  readonly cost: number | 'unknown' | 'unpriced';
}

export interface RunRow {
  readonly key: string;
  readonly login: string;
  readonly machine: string;
  readonly worker: string;
  readonly issue: number;
  readonly startedAt: number;
  readonly endedAt: number;
  readonly model: string;
  readonly stage?: string;
  readonly step?: string;
  readonly result: string;
  readonly trace?: RunTrace;
  readonly traces: readonly RunTrace[];
  readonly markers: readonly BoardEvent[];
}

export type FindingLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export type FindingRule =
  | 'D-01'
  | 'D-02'
  | 'D-03'
  | 'D-04'
  | 'D-05'
  | 'D-06'
  | 'D-07'
  | 'D-08'
  | 'D-09'
  | 'D-10'
  | 'D-11'
  | 'D-12'
  | 'D-13'
  | 'D-14'
  | 'D-15'
  | 'D-16'
  | 'D-17';

export interface Finding {
  readonly rule: FindingRule;
  readonly level: FindingLevel;
  readonly text: string;
  readonly url: string;
  readonly at: number;
  readonly login?: string;
}

export interface FindingGroup {
  readonly rule: FindingRule;
  readonly level: FindingLevel;
  readonly text: string;
  readonly todo: string;
  readonly findings: readonly Finding[];
}

export interface StageRow {
  readonly stage: string;
  readonly open: number;
  readonly held: number;
  readonly failing: number;
  readonly oldest?: string;
}

export interface FactoryBoardState {
  readonly reviewAnalytics?: ReviewAnalytics;
  readonly head: BoardHead;
  readonly runners: readonly RunnerCard[];
  readonly jobs: readonly JobRow[];
  readonly pulls: readonly PullRow[];
  readonly totals: DayTotals;
  readonly events: readonly BoardEvent[];
  readonly runs: readonly RunRow[];
  readonly findings: readonly Finding[];
  readonly stages: readonly StageRow[];
  readonly contributors: readonly string[];
}
