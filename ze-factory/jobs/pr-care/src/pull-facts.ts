import { notImplemented } from '@better-effect/kernel';
import type { PullLink } from '@better-effect/tools-pick';
import type { ProcessLayout } from '@better-effect/tools-process-docs';
import type { BoardIssue, BoardPull, PullCheck, TrackerComment } from '@better-effect/zf-model';
import type { MergeCheck } from '@better-effect/zf-ports';
import type { ItemMarker } from '@better-effect/zf-process-rules';

export interface PullFactsInput {
  readonly pull: BoardPull;
  readonly issue: BoardIssue | undefined;
  readonly morePulls?: boolean;
  readonly link: PullLink;
  readonly files: readonly string[] | undefined;
  readonly layout: ProcessLayout;
  readonly merge: MergeCheck | undefined;
  readonly mainSha: string | undefined;
  readonly checks: readonly PullCheck[] | undefined;
  readonly comments: readonly TrackerComment[] | undefined;
  readonly claimRefs: ReadonlySet<string>;
  readonly baseRef: string;
  readonly now: number;
}

export type PullFact =
  | 'no-issue'
  | 'not-open'
  | 'other-form'
  | 'process'
  | 'sync'
  | 'conflict'
  | 'failed-check'
  | 'waits-for-owner'
  | 'stale'
  | 'more-pulls'
  | 'returned-before'
  | 'cancelled-check'
  | 'not-read';

export interface PullFacts {
  readonly number: number;
  readonly headSha: string;
  readonly mainSha: string | undefined;
  readonly issue: number | undefined;
  readonly link: PullLink;
  readonly stage: string | undefined;
  readonly since: string | undefined;
  readonly facts: readonly PullFact[];
  readonly conflictFiles: readonly string[];
  readonly failedCheck: string | undefined;
  readonly markers: readonly ItemMarker[];
}

export const pullFactsOf: (input: PullFactsInput) => PullFacts = notImplemented;

export const isProcessPull: (files: readonly string[], layout: ProcessLayout) => boolean =
  notImplemented;

export const isSyncPull: (pull: BoardPull) => boolean = notImplemented;
