import type { Op } from '@better-effect/kernel';
import type { TelemetryRow, Usage } from '@better-effect/zf-model';

export interface TelemetryReading extends TelemetryRow {
  readonly lastEventAt: number;
  readonly sessions: number;
  readonly pricesChecked: string | undefined;
}
export type TelemetryCell = TelemetryReading | 'no-data';
export interface TelemetryLayout {
  readonly folder: string;
  readonly entry: string;
  readonly jobs?: string;
}
export interface TelemetryRun {
  readonly agentId: string;
  readonly runId: string;
  readonly endedAt?: number;
  readonly model?: string;
}
export interface TelemetryCache {
  readonly at: number;
  readonly rows: ReadonlyMap<string, TelemetryCell>;
}
export interface TelemetryReader {
  readonly read: (runs: readonly TelemetryRun[]) => Op<ReadonlyMap<string, TelemetryCell>>;
  readonly usage: (run: TelemetryRun) => Op<Usage>;
}
