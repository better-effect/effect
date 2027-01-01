import { notImplemented } from '@better-effect/kernel';
import type { BoardIssue, TrackerComment, DatedBlocker } from '@better-effect/zf-model';
import type { Drops } from './dropped-runs.ts';
export interface IdleInput {
  readonly issue: BoardIssue;
  readonly stage: string;
  readonly labelled: number;
  readonly freed: number;
  readonly comments: readonly TrackerComment[];
  readonly blockers: readonly DatedBlocker[];
}
export interface IdleFacts {
  readonly since: number;
  readonly why: string;
  readonly held: boolean;
  readonly drops?: Drops;
}
export const idleCandidates: (issues: readonly BoardIssue[]) => readonly BoardIssue[] =
  notImplemented;
export const idleFactsOf: (input: IdleInput) => IdleFacts | undefined = notImplemented;
