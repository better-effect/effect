import { notImplemented } from '@better-effect/kernel';
import type {
  Blocker,
  IssueSnapshot,
  PullCheck,
  PullSnapshot,
  QueueState,
  TrackerComment,
} from '@better-effect/zf-model';
import type { Fact } from './fact.ts';

export interface RequeueValues {
  readonly repairedAt: number;
  readonly openCauses: readonly number[];
  readonly pull: Omit<PullSnapshot, 'checks' | 'mergeState'>;
  readonly checks: readonly PullCheck[];
  readonly mergeState: string;
  readonly paths: readonly string[];
  readonly threads: number;
  readonly decision: string;
  readonly queue: QueueState;
  readonly blockers: readonly Blocker[];
  readonly issue: Pick<IssueSnapshot, 'number' | 'labels' | 'state'>;
  readonly claimRefs: readonly string[];
  readonly pullComments: readonly TrackerComment[];
  readonly issueComments: readonly TrackerComment[];
}

export type RequeueFacts = {
  readonly [Name in keyof RequeueValues]: Fact<RequeueValues[Name]>;
};

export interface RequeueSetting {
  readonly causes: readonly number[];
  readonly now: number;
  readonly repository: string;
  readonly personMerges: readonly string[];
}

export const pathsOf: (diff: string) => RequeueFacts['paths'] = notImplemented;

export const pullFactsOf: (
  pull: Fact<PullSnapshot>,
) => Pick<RequeueFacts, 'pull' | 'checks' | 'mergeState'> = notImplemented;

export const requeueProblem: (facts: RequeueFacts, setting: RequeueSetting) => string | undefined =
  notImplemented;
