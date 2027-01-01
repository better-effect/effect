import { err, ok } from '@better-effect/kernel';
import type { Op, OpResult } from '@better-effect/kernel';
import type {
  FailureClass,
  IssueSnapshot,
  JSONValue,
  PullSnapshot,
  TrackerComment,
  TrackerReview,
} from '@better-effect/zf-model';
import { TrackerError } from '@better-effect/zf-model';
import type {
  IssueStanding,
  LabelChange,
  LabelTimes,
  LabelledIssue,
  TrackerPort,
} from '@better-effect/zf-ports';
import type { TrackerSeed } from './fake-tracker-types.ts';

export const READS: ReadonlySet<keyof TrackerPort> = Object.freeze(
  new Set<keyof TrackerPort>([
    'login',
    'canWrite',
    'issue',
    'labelTimes',
    'comments',
    'pull',
    'pullComments',
    'pullLabels',
    'openPullOf',
    'endedPullOf',
    'queueState',
    'groupRuns',
    'mergeGroupRuns',
    'issuesWithLabel',
    'issueStanding',
    'finishedParents',
    'subIssues',
    'unresolvedThreads',
    'reviewThreads',
    'bodyHistory',
    'reviewDecision',
    'newestQuestion',
    'dependencies',
    'claimRefs',
    'questionRefs',
    'sweepLog',
    'search',
    'issuesCreatedBy',
    'failedLog',
  ]),
);

export function fault(
  message: string,
  failureClass: FailureClass,
  status: number | undefined,
  write: boolean,
): TrackerError {
  return new TrackerError({ message, class: failureClass, status, write });
}

export function notFound(what: string, write: boolean): TrackerError {
  return fault(`${what} not found`, 'unrecognized', 404, write);
}

export interface PullLabelBook {
  readonly of: (pr: number) => readonly string[];
  readonly change: (pr: number, change: LabelChange) => void;
}

export function pullLabelBook(
  seed: Readonly<Record<number, readonly string[]>> | undefined,
): PullLabelBook {
  const held = new Map<number, readonly string[]>();
  for (const [pr, labels] of Object.entries(seed ?? {})) held.set(Number(pr), [...labels]);
  const of = (pr: number): readonly string[] => held.get(pr) ?? [];
  return {
    of,
    change: (pr, change) => {
      const kept = of(pr).filter((label) => !change.remove.includes(label));
      held.set(pr, [...kept, ...change.add.filter((label) => !kept.includes(label))]);
    },
  };
}

interface ListSource {
  readonly invoke: <A>(
    method: keyof TrackerPort,
    args: readonly JSONValue[],
    answer: () => OpResult<A, TrackerError>,
  ) => Op<A, TrackerError>;
  readonly seed: TrackerSeed;
  readonly issues: ReadonlyMap<number, IssueSnapshot>;
  readonly authors: ReadonlyMap<number, string>;
}

function since<A>(what: string, text: string, use: (at: number) => A): OpResult<A, TrackerError> {
  const at = Date.parse(text);
  return Number.isNaN(at)
    ? err(fault(`${what} is no time`, 'unrecognized', undefined, false))
    : ok(use(at));
}

function labelledOf(
  { seed, issues, authors }: ListSource,
  label: string,
  from: number,
): readonly LabelledIssue[] {
  return [...issues.values()].flatMap((issue): readonly LabelledIssue[] => {
    const closedAt = seed.closedAt?.[issue.number];
    const open = issue.state !== 'closed';
    if (!issue.labels.includes(label)) return [];
    if (!open && !(Date.parse(closedAt ?? '') >= from)) return [];
    const author = authors.get(issue.number) ?? '';
    const { number, title, body, labels } = issue;
    const trusted = !(seed.untrustedAuthors ?? []).includes(author);
    return [
      {
        number,
        title,
        body,
        labels,
        open,
        trusted,
        ...(open || closedAt === undefined ? {} : { closedAt }),
      },
    ];
  });
}

function standingOf(
  { seed, authors }: ListSource,
  { number, state }: IssueSnapshot,
): IssueStanding {
  const author = authors.get(number) ?? seed.login;
  return {
    open: state !== 'closed',
    reopened: (seed.reopened ?? []).includes(number),
    author,
    trusted: !(seed.untrustedAuthors ?? []).includes(author),
  };
}

export function listReads(
  source: ListSource,
): Pick<TrackerPort, 'mergeGroupRuns' | 'issuesWithLabel' | 'issueStanding'> {
  return {
    mergeGroupRuns: (after) =>
      source.invoke('mergeGroupRuns', [after], () =>
        since('the start of the runs', after, (at) =>
          (source.seed.mergeGroupRuns ?? []).filter((run) => Date.parse(run.startedAt) >= at),
        ),
      ),
    issuesWithLabel: (label, closedSince) =>
      source.invoke('issuesWithLabel', [label, closedSince], () =>
        since('the time of the close', closedSince, (at) => labelledOf(source, label, at)),
      ),
    issueStanding: (n) =>
      source.invoke('issueStanding', [n], () => {
        const issue = source.issues.get(n);
        return issue === undefined
          ? err(notFound(`issue #${String(n)}`, false))
          : ok(standingOf(source, issue));
      }),
  };
}

export function ownComment(input: {
  readonly id: number;
  readonly url: string;
  readonly author: string;
  readonly at: string;
  readonly body: string;
}): TrackerComment {
  const { id, url, author, at, body } = input;
  return { id, url, author, createdAt: at, updatedAt: at, body, trusted: true };
}

export function ownReview(input: {
  readonly id: number;
  readonly author: string;
  readonly pull: PullSnapshot;
  readonly body: string;
  readonly at: string;
}): TrackerReview {
  const { id, author, pull, body, at } = input;
  return {
    id,
    author,
    state: 'COMMENTED',
    commitId: pull.headSha,
    body,
    submittedAt: at,
    url: `${pull.url}#pullrequestreview-${String(id)}`,
    trusted: true,
  };
}

export function conversationOf(
  seeded: readonly TrackerComment[],
  posted: readonly TrackerComment[] | undefined,
): readonly TrackerComment[] {
  const known = new Set(seeded.map((comment) => comment.id));
  return [...seeded, ...(posted ?? []).filter((comment) => !known.has(comment.id))];
}

interface LabelBook {
  readonly read: (n: number, label: string) => LabelTimes;
  readonly patch: (n: number, before: readonly string[], after: readonly string[]) => void;
}

export function labelBook(seed: TrackerSeed, now: () => string): LabelBook {
  const changed = new Map<string, LabelTimes>();
  const keyOf = (n: number, label: string) => `${String(n)}:${label}`;
  const read = (n: number, label: string): LabelTimes =>
    changed.get(keyOf(n, label)) ??
    seed.labelTimes?.[n]?.[label] ?? { on: undefined, off: undefined };
  const patch = (n: number, before: readonly string[], after: readonly string[]): void => {
    for (const label of new Set([...before, ...after])) {
      const on = after.includes(label);
      if (on !== before.includes(label))
        changed.set(keyOf(n, label), { ...read(n, label), [on ? 'on' : 'off']: now() });
    }
  };
  return { read, patch };
}

export function parentReads({
  seed,
  invoke,
  issues,
}: ListSource): Pick<TrackerPort, 'finishedParents' | 'subIssues'> {
  return {
    finishedParents: () =>
      invoke('finishedParents', [], () =>
        ok((seed.finishedParents ?? []).filter((row) => issues.get(row.number)?.state === 'open')),
      ),
    subIssues: (n) =>
      invoke('subIssues', [n], () =>
        issues.has(n) ? ok(seed.subIssues?.[n] ?? []) : err(notFound(`issue #${String(n)}`, false)),
      ),
  };
}
