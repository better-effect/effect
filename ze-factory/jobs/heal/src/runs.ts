import { notImplemented } from '@better-effect/kernel';
import type { RunOutcome, TrackerComment } from '@better-effect/zf-model';

export interface CountedRun {
  readonly at: string;
  readonly stage: string;
  readonly outcome: RunOutcome;
  readonly class: string;
  readonly gate: string;
  readonly cost: number | 'unknown' | 'unpriced';
  readonly run: string;
  readonly cause: string;
}

export const runsOf: (comments: readonly TrackerComment[], since: number) => readonly CountedRun[] =
  notImplemented;
