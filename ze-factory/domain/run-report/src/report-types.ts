import type { BounceRow } from './bounces.ts';
import type { FolderFacts } from './folder.ts';
import type { ReportEvent } from './events.ts';
import type { RunEnd } from './runs.ts';
import type { VerdictRow } from './verdicts.ts';

export const PHASES: readonly string[] = Object.freeze([
  'claim to order',
  'order to first result',
  'first result to accepted',
  'accepted to run ended',
]);

export interface ReportInput {
  readonly events: readonly ReportEvent[];
  readonly folders: ReadonlyMap<string, FolderFacts>;
  readonly unreadable: number;
  readonly from: number;
  readonly to: number;
}
export interface OrderRow {
  readonly state: string;
  readonly counts: Readonly<Record<string, number>>;
  readonly total: number;
}
export interface CauseRow {
  readonly outcome: string;
  readonly cause: string;
  readonly count: number;
}
export interface PhaseStat {
  readonly runs: number;
  readonly median: number;
  readonly max: number;
}
export interface TimeRow {
  readonly state: string;
  readonly phases: readonly (PhaseStat | undefined)[];
}
export interface RoundRow {
  readonly group: string;
  readonly key: string;
  readonly count: number;
}
export interface TokenRow {
  readonly label: string;
  readonly runs: number;
  readonly sum: number;
  readonly median: number;
}
export interface ExpensiveRow {
  readonly runID: string;
  readonly state: string;
  readonly tokens: number;
}
export interface TokenSection {
  readonly known: number;
  readonly runs: number;
  readonly byState: readonly TokenRow[];
  readonly byModel: readonly TokenRow[];
  readonly top: readonly ExpensiveRow[];
}
export interface HeavyRow {
  readonly kind: string;
  readonly jobs: number;
  readonly median: number;
  readonly p90: number;
  readonly max: number;
}
export interface SkipRow {
  readonly why: string;
  readonly count: number;
}
export interface RunReport {
  readonly from: number;
  readonly to: number;
  readonly ends: readonly RunEnd[];
  readonly orders: readonly OrderRow[];
  readonly causes: readonly CauseRow[];
  readonly times: readonly TimeRow[];
  readonly rounds: readonly RoundRow[];
  readonly verdicts: readonly VerdictRow[];
  readonly bounces: readonly BounceRow[];
  readonly tokens: TokenSection;
  readonly heavy: readonly HeavyRow[];
  readonly skips: readonly SkipRow[];
  readonly unreadable: number;
  readonly unposted: number;
}
