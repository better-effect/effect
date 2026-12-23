import type { Blocker } from '@better-effect/tools-pick';
import type {
  GroupRun,
  IssueSnapshot,
  PullCheck,
  EndedPull,
  PullSnapshot,
  QueueState,
  TrackerComment,
  FailureClass,
} from '@better-effect/zf-model';
import type { TrackerPort } from '@better-effect/zf-ports';
import type { Call, Hook } from './fake-bench.ts';
import type { ReviewSeed } from './fake-review-methods.ts';

export interface TrackerSeed extends ReviewSeed {
  readonly repository: string;
  readonly canWrite?: boolean;
  readonly issues?: readonly IssueSnapshot[];
  readonly pulls?: readonly PullSnapshot[];
  readonly refs?: readonly string[];
  readonly sweepLog?: number;
  readonly comments?: Readonly<Record<number, readonly TrackerComment[]>>;
  readonly blockers?: Readonly<Record<number, readonly Blocker[]>>;
  readonly queues?: Readonly<Record<number, QueueState>>;
  readonly groupRuns?: Readonly<Record<number, readonly GroupRun[]>>;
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
}

export function ownPull(pull: PullSnapshot, repository: string): boolean {
  return pull.headRepository.toLowerCase() === repository.toLowerCase();
}

export function endedOf(list: readonly PullSnapshot[], repository: string): EndedPull | undefined {
  const own = list.filter((p) => ownPull(p, repository));
  if (own.some((p) => p.state === 'open')) return undefined;
  const ended = own
    .filter((p) => p.trusted)
    .toSorted((a, b) => b.number - a.number)
    .at(0);
  if (ended === undefined || ended.state === 'open') return undefined;
  return {
    number: ended.number,
    state: ended.state,
    closedAt: ended.closedAt ?? '',
    headRepository: ended.headRepository,
    crossRepository: false,
    ...(ended.mergedAt === undefined ? {} : { mergedAt: ended.mergedAt }),
  };
}
