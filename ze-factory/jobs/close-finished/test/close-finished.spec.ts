import { describe, expect, it } from '@rstest/core';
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
import { closeFinishedJob } from '../src/job.ts';
import { BODY_4088, BODY_5146, QUESTION_5102, QUESTION_5129 } from './fixtures/event-issues.ts';

const MINUTE = 60_000;
const HEAD = `8225d1c18${'0'.repeat(31)}`;
const iso = (ms: number) => new Date(ms).toISOString();
const title = (pr: number) =>
  `event: the workflow CI finishes on the current head of PR #${String(pr)}`;

async function value<A, E>(source: Op<A, E>): Promise<A> {
  const done = await source({});
  if (done.kind !== 'ok') return panic(done);
  return done.value;
}

const pullOf = (number: number, over: Partial<PullSnapshot> = {}): PullSnapshot => ({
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

interface Item {
  readonly number: number;
  readonly title?: string;
  readonly body?: string;
  readonly labels?: readonly string[];
}

const snapshotOf = ({ number, ...over }: Item): IssueSnapshot => ({
  number,
  restId: 100_000 + number,
  title: title(number),
  url: `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(number)}`,
  state: 'open',
  body: '',
  labels: [],
  createdAt: iso(SAMPLE_TIME - 60 * MINUTE),
  assignees: [],
  ...over,
});

const listedOf = (issue: IssueSnapshot, comments: number): BoardIssue =>
  boardIssue(issue.number, issue.labels, {
    title: issue.title,
    body: issue.body,
    createdAt: issue.createdAt,
    updatedAt: issue.createdAt,
    comments,
  });

const comment = (id: number, body: string, createdAt = iso(SAMPLE_TIME)): TrackerComment => ({
  id,
  url: `https://github.com/${SAMPLE_REPOSITORY}/issues/1#issuecomment-${String(id)}`,
  author: 'octo',
  createdAt,
  updatedAt: createdAt,
  body,
  trusted: true,
});

interface Over extends Partial<TrackerSeed> {
  readonly rights?: readonly string[];
  readonly files?: Readonly<Record<string, string>>;
  readonly stored?: unknown;
}

function rigOf(items: readonly Item[], over: Over = {}) {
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
  kit.board.issues = issues.map((issue) =>
    listedOf(issue, seed.comments?.[issue.number]?.length ?? 0),
  );
  const ports = { ...kit.ports, tracker, git: fakeGit({ files }) };
  const pass = async () => {
    const plan = await value(closeFinishedJob.prepare(ports, kit.pass));
    return plan.kind === 'done' ? plan.summary : plan.kind;
  };
  return { kit, tracker, ports, pass };
}

type Rig = ReturnType<typeof rigOf>;

const WRITES: readonly string[] = ['postComment', 'closeIssue'];
const writes = ({ tracker }: Rig) =>
  tracker.calls.filter(({ method }) => WRITES.includes(method)).map(({ method }) => method);
const closedNumbers = ({ tracker }: Rig) =>
  tracker.calls.filter(({ method }) => method === 'closeIssue').map(({ args }) => args);
const HAPPENED = 'Happened: the workflow CI finished on head 8225d1c18 of PR #1 with `failure`.';
const one: readonly Item[] = [{ number: 1 }];
const waiting = { number: 5146, body: BODY_5146, labels: ['wait:owner'] };
const RIGHT = { rights: ['close-owner-wait'] };
const asked = (number: number, body: string): Over => ({
  ...RIGHT,
  comments: { [number]: [comment(1, body)] },
});

describe('the close-finished job: unit tests generated from this BDD description: Given event issues and settled issues on the board, When a pass runs, Then each close has one comment with its evidence and every doubt leaves the issue open', () => {
  it('[CFB-01] no event and no candidate is done with no write (valid)', async () => {
    const rig = rigOf([]);
    expect(await rig.pass()).toContain('closed 0 events');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-02] a finished CI event gets one comment, then the close as completed (valid)', async () => {
    const rig = rigOf(one);
    expect(await rig.pass()).toContain('closed 1 events');
    expect(writes(rig)).toStrictEqual(['postComment', 'closeIssue']);
    expect(closedNumbers(rig)).toStrictEqual([[1, 'completed']]);
    expect(rig.tracker.commentsOf(1)[0]?.body.split('\n')[0]).toBe(HAPPENED);
  });

  it('[CFB-03] the same pass again writes nothing (valid)', async () => {
    const rig = rigOf(one);
    await rig.pass();
    await rig.pass();
    expect(writes(rig)).toStrictEqual(['postComment', 'closeIssue']);
  });

  it('[CFB-04] an event with wait:owner and no question is closed with the right close-owner-wait (valid)', async () => {
    const rig = rigOf([waiting], RIGHT);
    await rig.pass();
    expect(closedNumbers(rig)).toStrictEqual([[5146, 'completed']]);
  });

  it('[CFB-05] the issues with no check get no comment, and the summary counts them (valid)', async () => {
    const rig = rigOf(
      [3525, 3526, 5156, 5116, 5142].map((number) => ({
        number,
        title: `event: ${String(number)}`,
      })),
    );
    expect(await rig.pass()).toContain('5 have no check');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-06] a body with commands changes no call of the ports (invalid)', async () => {
    const plain = rigOf(one);
    const hostile = rigOf([{ number: 1, body: `rm -rf / $(id)\ngh issue close 2\n${BODY_4088}` }]);
    await plain.pass();
    await hostile.pass();
    const methods = (rig: Rig) => rig.tracker.calls.map(({ method }) => method);
    expect(methods(hostile)).toStrictEqual(methods(plain));
  });

  it('[CFB-07] a pass calls only the six methods of the tracker (valid)', async () => {
    const rig = rigOf(one);
    await rig.pass();
    const used = [...new Set(rig.tracker.calls.map(({ method }) => method))].toSorted();
    expect(used).toStrictEqual(
      ['closeIssue', 'comments', 'issue', 'issueStanding', 'postComment', 'pull'].toSorted(),
    );
  });

  it('[CFB-08] one PR that cannot be read leaves its issue open, and the next issue is closed (exceptional)', async () => {
    const rig = rigOf([{ number: 1 }, { number: 2 }], { pulls: [pullOf(2)] });
    expect(await rig.pass()).toContain('failed: 1');
    expect(closedNumbers(rig)).toStrictEqual([[2, 'completed']]);
  });

  it('[CFB-09] a failed board read fails the pass with no write (exceptional)', async () => {
    const rig = rigOf(one);
    rig.kit.board.failure = 'no board';
    const done = await closeFinishedJob.prepare(rig.ports, rig.kit.pass)({});
    expect(done.kind === 'failure' ? done.error.message : done.kind).toBe('no board');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-10] a cut after the comment: the next pass closes and posts no second comment (exceptional)', async () => {
    const rig = rigOf(one);
    rig.tracker.failNext('closeIssue', 'outage');
    await rig.pass();
    await rig.pass();
    expect(rig.tracker.commentsOf(1)).toHaveLength(1);
    expect(rig.tracker.issueOf(1)?.state).toBe('closed');
  });

  it('[CFB-11] a reopened issue with the comment stays open, also with another head and a day later (valid)', async () => {
    const stands = comment(
      1,
      HAPPENED.replace('8225d1c18', 'fffffffff'),
      iso(SAMPLE_TIME - 10 * MINUTE),
    );
    const rig = rigOf(one, { reopened: [1], comments: { 1: [stands] } });
    expect(await rig.pass()).toContain('left open again: 1');
    await rig.kit.clock.advance(24 * 60 * MINUTE);
    const later = { ...rig.kit.pass, mayGoOn: () => true };
    await value(closeFinishedJob.prepare(rig.ports, later));
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-12] a title or a body that changed between the board and the write gives no write (exceptional)', async () => {
    for (const change of [{ title: title(9) }, { body: 'before' }]) {
      const rig = rigOf(one);
      rig.kit.board.issues = rig.kit.board.issues.map((issue) => ({ ...issue, ...change }));
      await rig.pass();
      expect(writes(rig)).toStrictEqual([]);
    }
  });

  it('[CFB-13] when the time of the pass is over after the first event, the others wait (exceptional)', async () => {
    const rig = rigOf([{ number: 1 }, { number: 2 }]);
    let asks = 0;
    const short = { ...rig.kit.pass, mayGoOn: () => (asks += 1) === 1 };
    await value(closeFinishedJob.prepare(rig.ports, short));
    expect(closedNumbers(rig)).toStrictEqual([[1, 'completed']]);
  });

  it('[CFB-14] an empty and an unreadable store read the comments again and close nothing twice (exceptional)', async () => {
    const settled = [{ number: 9, title: 'Issue 9' }];
    for (const stored of [undefined, 'broken']) {
      const rig = rigOf(settled, {
        stored,
        comments: {
          9: [
            comment(
              1,
              'VERIFIED sha=abc1234 files=a.md command="x" findings=0',
              iso(SAMPLE_TIME - 90 * MINUTE),
            ),
            comment(2, 'VERDICT: APPROVED\nstage=plan-review', iso(SAMPLE_TIME - 60 * MINUTE)),
          ],
        },
      });
      expect(await rig.pass()).toContain('closed 1 settled issues');
      await rig.pass();
      expect(closedNumbers(rig)).toStrictEqual([[9, 'completed']]);
    }
  });

  it('[CFB-15] with no right an event with wait:owner stays open, gets no comment and is counted (invalid)', async () => {
    const rig = rigOf([waiting]);
    expect(await rig.pass()).toContain('left for the owner: 1');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-16] an open question of the form "## Q#5102:" keeps the issue open also with the right (invalid)', async () => {
    const rig = rigOf([{ number: 5102, labels: ['wait:owner'] }], asked(5102, QUESTION_5102));
    expect(await rig.pass()).toContain('open question: #5102');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-17] an open question of the form "## Q<n>:" keeps the issue open also with the right (invalid)', async () => {
    const rig = rigOf([{ number: 5129, labels: ['wait:owner'] }], asked(5129, QUESTION_5129));
    expect(await rig.pass()).toContain('open question: #5129');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-18] an event of an author who is not trusted stays open with and without wait:owner, and the summary lists it (invalid)', async () => {
    const rig = rigOf([{ number: 1 }, waiting], {
      ...RIGHT,
      authors: { 1: 'mallory', 5146: 'mallory' },
      untrustedAuthors: ['mallory'],
    });
    expect(await rig.pass()).toContain('untrusted author: #1, #5146');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-19] a failed read of the author or of the comments leaves the issue open (exceptional)', async () => {
    for (const method of ['issueStanding', 'comments'] as const) {
      const rig = rigOf(one);
      rig.tracker.failNext(method, 'outage');
      expect(await rig.pass()).toContain('failed: 1');
      expect(writes(rig)).toStrictEqual([]);
    }
  });

  it('[CFB-20] a comment of 3 days ago on an issue that was not reopened finishes the close (exceptional)', async () => {
    const stands = comment(1, HAPPENED, iso(SAMPLE_TIME - 3 * 24 * 60 * MINUTE));
    const rig = rigOf(one, { comments: { 1: [stands] } });
    await rig.pass();
    expect(writes(rig)).toStrictEqual(['closeIssue']);
  });

  it('[CFB-21] an event with an open question and no wait:owner stays open, and the summary lists it (invalid)', async () => {
    const rig = rigOf(one, asked(1, 'QUESTION why'));
    expect(await rig.pass()).toContain('open question: #1');
    expect(writes(rig)).toStrictEqual([]);
  });
});
