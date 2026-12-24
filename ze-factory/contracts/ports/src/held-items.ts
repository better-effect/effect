import type { IssueSnapshot, TrackerComment } from '@better-effect/zf-model';

export interface HeldItem {
  readonly issue: IssueSnapshot;
  readonly comments: readonly TrackerComment[] | undefined;
}

export type HeldItems = ReadonlyMap<number, HeldItem>;
