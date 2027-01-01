import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts, JobPass, JobFault } from '@better-effect/zf-job-contract';
import type { Board, ItemSnapshot } from '@better-effect/zf-model';
import type { RecordEntry } from './store.ts';
import type { Walked } from './walk.ts';

export const RECORDS_PER_PASS = 30;
export interface StageInput {
  readonly snapshot: ItemSnapshot;
  readonly label: string;
  readonly now: number;
}
export interface RecordInput {
  readonly board: Board;
  readonly walked: Walked;
  readonly held: Readonly<Record<string, RecordEntry>>;
}
export interface Records {
  readonly records: Readonly<Record<string, RecordEntry>>;
  readonly differs: ReadonlyMap<number, string>;
  readonly unjudged: ReadonlySet<string>;
  readonly failed: number;
}
export const labelDiffers: (input: StageInput) => boolean = notImplemented;
export const readRecords: (
  ports: JobPassPorts,
  pass: JobPass,
  input: RecordInput,
) => Op<Records, JobFault> = notImplemented;
