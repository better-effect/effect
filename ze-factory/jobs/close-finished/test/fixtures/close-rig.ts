import { panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { boardIssue, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type {
  BoardIssue,
  IssueSnapshot,
  PullSnapshot,
  TrackerComment,
} from '@better-effect/zf-model';
import { SAMPLE_REPOSITORY, SAMPLE_TIME, fakeGit, fakeTracker } from '@better-effect/zf-testkit';
import type { TrackerSeed } from '@better-effect/zf-testkit';
import { closeFinishedJob } from '../../src/job.ts';
import { NEW_EVENT_BODY } from './event-issues.ts';

export const MINUTE = 60_000;
export const HEAD = `8225d1c18${'0'.repeat(31)}`;
export const iso = (ms: number) => new Date(ms).toISOString();
export const title = (pr: number) =>
  `event: the workflow CI finishes on the current head of PR #${String(pr)}`;

export async function value<A, E>(source: Op<A, E>): Promise<A> {
  const done = await source({});
  if (done.kind !== 'ok') return panic(done);
  return done.value;
}

export const pullOf = (number: number, over: Partial<PullSnapshot> = {}): PullSnapshot => ({
  number,
  title: `Pull ${String(number)}`,
  url: `https://github.com/${SAMPLE_REPOSITORY}/pull/${String(number)}`,
  body: '',
  draft: false,
  state: 'open',
  mergeable: 'MERGEABLE',
  mergeState: 'clean',
  branch: `pr-${String(number)}`,
  headRepository: SAMPLE_REPOSITORY,
  trusted: true,
  headSha: HEAD,
  checks: [{ name: 'CI', status: 'failure', link: 'https://checks/1', runId: 1 }],
  reviews: [],
  reviewComments: [],
  ...over,
});

export interface Item {
  readonly number: number;
  readonly title?: string;
  readonly body?: string;
  readonly labels?: readonly string[];
  readonly state?: 'open' | 'closed';
  readonly blockedBy?: number;
  readonly updatedAt?: string;
}

const snapshotOf = ({ number, title: named, body, labels, state }: Item): IssueSnapshot => ({
  number,
  restId: 100_000 + number,
  title: named ?? title(number),
  url: `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(number)}`,
  state: state ?? 'open',
  body: body ?? (named === undefined ? NEW_EVENT_BODY : ''),
  labels: labels ?? [],
  createdAt: iso(SAMPLE_TIME - 60 * MINUTE),
  assignees: [],
});

const listedOf = (issue: IssueSnapshot, comments: number, item: Item): BoardIssue =>
  boardIssue(issue.number, issue.labels, {
    title: issue.title,
    body: issue.body,
    createdAt: issue.createdAt,
    updatedAt: item.updatedAt ?? issue.createdAt,
    blockedBy: item.blockedBy ?? 0,
    comments,
  });

export const comment = (
  id: number,
  body: string,
  createdAt = iso(SAMPLE_TIME),
): TrackerComment => ({
  id,
  url: `https://github.com/${SAMPLE_REPOSITORY}/issues/1#issuecomment-${String(id)}`,
  author: 'octo',
  createdAt,
  updatedAt: createdAt,
  body,
  trusted: true,
});

export const SETTLED = { number: 9, title: 'Issue 9', labels: ['stage:plan-review'] };
export const settledBy = (...later: readonly TrackerComment[]): Over => ({
  comments: {
    9: [
      comment(
        1,
        'VERIFIED sha=abc1234 files=a.md command="x" findings=0',
        iso(SAMPLE_TIME - 90 * MINUTE),
      ),
      comment(2, 'VERDICT: APPROVED\nstage=plan-review', iso(SAMPLE_TIME - 60 * MINUTE)),
      ...later,
    ],
  },
});
export const claimed = (until: number) =>
  comment(
    3,
    `CLAIM stage=plan worker=a model=b lease-until=${iso(until)} step=x head=none`,
    iso(SAMPLE_TIME - 5 * MINUTE),
  );

export interface Over extends Partial<TrackerSeed> {
  readonly rights?: readonly string[];
  readonly files?: Readonly<Record<string, string>>;
  readonly stored?: unknown;
}

export function rigOf(items: readonly Item[], over: Over = {}) {
  const { rights = [], files = {}, stored, ...seed } = over;
  const kit = jobPortsKit({ job: 'close-finished', rights, stored });
  const issues = items.map(snapshotOf);
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues,
      pulls: items.map(({ number }) => pullOf(number)),
      ...seed,
    },
    kit.clock,
  );
  kit.board.issues = issues
    .map((issue, at) =>
      listedOf(issue, seed.comments?.[issue.number]?.length ?? 0, items[at] ?? issue),
    )
    .filter((_, at) => issues[at]?.state === 'open');
  const ports = { ...kit.ports, tracker, git: fakeGit({ files, remote: { 'origin/main': HEAD } }) };
  const pass = async () => {
    const plan = await value(closeFinishedJob.prepare(ports, kit.pass));
    return plan.kind === 'done' ? plan.summary : plan.kind;
  };
  return { kit, tracker, ports, pass };
}

export type Rig = ReturnType<typeof rigOf>;

const WRITES: readonly string[] = ['postComment', 'closeIssue'];
export const writes = ({ tracker }: Rig) =>
  tracker.calls.filter(({ method }) => WRITES.includes(method)).map(({ method }) => method);
export const closedNumbers = ({ tracker }: Rig) =>
  tracker.calls.filter(({ method }) => method === 'closeIssue').map(({ args }) => args);
export const HAPPENED =
  'Happened: the workflow CI finished on head 8225d1c18 of PR #1 with `failure`.';
export const EVIDENCE = `${HAPPENED}\nHead: ${HEAD}\nCheck: https://checks/1`;
export const one: readonly Item[] = [{ number: 1 }];
export const waiting = { number: 60, body: NEW_EVENT_BODY, labels: ['wait:owner'] };
export const RIGHT = { rights: ['close-owner-wait'] };
export const asked = (number: number, body: string): Over => ({
  ...RIGHT,
  comments: { [number]: [comment(1, body)] },
});
