import type {
  DatedBlocker,
  GroupRun,
  IssueSnapshot,
  PullCheck,
  EndedPull,
  PullSnapshot,
  QueueState,
  TrackerComment,
  FailureClass,
} from '@better-effect/zf-model';
import type {
  LabelTimes,
  MergeGroupRun,
  TrackerPort,
  ParentIssue,
  SubIssue,
} from '@better-effect/zf-ports';
import type { Call, Hook } from './fake-bench.ts';
import type { ReviewSeed } from './fake-review-methods.ts';

export interface TrackerSeed extends ReviewSeed {
  readonly repository: string;
  readonly canWrite?: boolean;
  readonly labelTimes?: Readonly<Record<number, Readonly<Record<string, LabelTimes>>>>;
  readonly parents?: Readonly<Record<number, number>>;
  readonly issues?: readonly IssueSnapshot[];
  readonly pulls?: readonly PullSnapshot[];
  readonly refs?: readonly string[];
  readonly sweepLog?: number;
  readonly comments?: Readonly<Record<number, readonly TrackerComment[]>>;
  readonly blockers?: Readonly<Record<number, readonly DatedBlocker[]>>;
  readonly queues?: Readonly<Record<number, QueueState>>;
  readonly groupRuns?: Readonly<Record<number, readonly GroupRun[]>>;
  readonly mergeGroupRuns?: readonly MergeGroupRun[];
  readonly closedAt?: Readonly<Record<number, string>>;
  readonly untrustedAuthors?: readonly string[];
  readonly finishedParents?: readonly ParentIssue[];
  readonly subIssues?: Readonly<Record<number, readonly SubIssue[]>>;
  readonly reopened?: readonly number[];
  readonly pullLabels?: Readonly<Record<number, readonly string[]>> | undefined;
  readonly commitStatuses?: Readonly<Record<number, readonly PullCheck[]>>;
  readonly threads?: Readonly<Record<number, number>> | undefined;
  readonly decisions?: Readonly<Record<number, string>> | undefined;
  readonly newestQuestion?: number | undefined;
  readonly authors?: Readonly<Record<number, string>> | undefined;
}

export interface VerdictStatus {
  readonly sha: string;
  readonly state: 'success' | 'pending' | 'failure';
  readonly description: string;
}

export interface FakeTracker extends TrackerPort {
  readonly calls: readonly Call<keyof TrackerPort>[];
  failNext: (
    method: keyof TrackerPort,
    failureClass: FailureClass,
    options?: { readonly applied: boolean },
  ) => void;
  before: (method: keyof TrackerPort, fn: Hook) => void;
  commentsOf: (n: number) => readonly TrackerComment[];
  labelsOf: (n: number) => readonly string[];
  refs: () => readonly string[];
  dependenciesOf: (n: number) => readonly number[];
  issueOf: (n: number) => IssueSnapshot | undefined;
  pullOf: (n: number) => PullSnapshot | undefined;
  pullLabelsOf: (n: number) => readonly string[];
  statuses: () => readonly VerdictStatus[];
  addComment: (n: number, comment: TrackerComment) => void;
  setLabels: (n: number, labels: readonly string[]) => void;
}

export function endedOf(list: readonly PullSnapshot[], repository: string): EndedPull | undefined {
  if (list.some((p) => p.state === 'open' && p.headRepository === repository)) return undefined;
  const ended = list
    .filter((p) => p.state !== 'open')
    .toSorted((a, b) => b.number - a.number)
    .at(0);
  if (ended === undefined || ended.state === 'open') return undefined;
  return {
    ...(ended.baseBranch === undefined ? {} : { baseBranch: ended.baseBranch }),
    number: ended.number,
    state: ended.state,
    closedAt: ended.closedAt ?? '',
    headRepository: ended.headRepository,
    crossRepository: ended.headRepository !== repository,
    ...(ended.mergedAt === undefined ? {} : { mergedAt: ended.mergedAt }),
  };
}
