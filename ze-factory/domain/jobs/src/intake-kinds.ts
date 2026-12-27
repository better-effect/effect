import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Board } from '@better-effect/zf-model';
import type { IssueTrackerPort, Log, TrackerPacing } from '@better-effect/zf-ports';

export const KINDS_PER_PASS = 20;

export interface KindsSet {
  readonly signed: ReadonlySet<number>;
  readonly labelled: number;
}
export interface KindPorts {
  readonly tracker: Pick<IssueTrackerPort, 'issue' | 'comments' | 'addLabel' | 'removeLabel'> &
    Pick<TrackerPacing, 'heldItems' | 'budget'>;
  readonly log: Log;
}
export interface KindInput {
  readonly board: Board;
  readonly now: number;
  readonly clears: boolean;
  readonly batch: number;
  readonly mayGoOn: () => boolean;
}

export const setKinds: (ports: KindPorts, input: KindInput) => Op<KindsSet> = notImplemented;
