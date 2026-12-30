import { notImplemented } from '@better-effect/kernel';
import type {
  IssueSnapshot,
  PullSnapshot,
  QueueState,
  TrackerComment,
} from '@better-effect/zf-model';

export interface RequeueFacts {
  readonly causes: readonly number[];
  readonly repairedAt: number;
  readonly repository: string;
  readonly pull: PullSnapshot;
  readonly issue: Pick<IssueSnapshot, 'number' | 'labels' | 'state'>;
  readonly claimRefs: readonly string[];
  readonly queue: QueueState;
  readonly pullComments: readonly TrackerComment[];
  readonly issueComments: readonly TrackerComment[];
  readonly threads: number;
  readonly decision: string;
  readonly diff: string | undefined;
  readonly personMerges: readonly string[];
}

export const requeueProblem: (facts: RequeueFacts) => string | undefined = notImplemented;
