import type { DatedBlocker, IssueSnapshot, TrackerComment } from '@better-effect/zf-model';

export interface HeldItem {
  readonly issue: IssueSnapshot;
  readonly comments: readonly TrackerComment[] | undefined;
  readonly blockers?: readonly DatedBlocker[];
}

export type HeldItems = ReadonlyMap<number, HeldItem>;

export interface ItemsOptions {
  readonly blockers?: readonly number[];
  readonly watched?: boolean;
}
