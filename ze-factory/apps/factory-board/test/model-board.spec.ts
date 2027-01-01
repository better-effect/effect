import { describe, expect, it } from '@rstest/core';
import {
  factoryBoardState,
  filterByContributor,
  heldIssues,
  markedComments,
  skippedComments,
  slotIssues,
} from '../src/index.ts';
import type { BoardComment, BoardInput, FactoryBoardState, PullFacts } from '../src/index.ts';
import { mergedCounts } from '../src/model/order.ts';

const NOW = Date.parse('2026-12-21T18:52:00Z');
const SWEEP_LOG = 3050;
const START_AT = '2026-12-21T15:25:53Z';
const HEAD_FULL = '7bf2a9e2c588324a513bdacaaf0ddf9e795308e4';

function urlOf(id: number, issue: number): string {
  return `https://github.com/better-effect/effect/issues/${String(issue)}#issuecomment-${String(id)}`;
}

function comment(
  id: number,
  issue: number,
  author: string,
  body: string,
  createdAt: string,
  updatedAt: string = createdAt,
): BoardComment {
  return { id, issue, author, createdAt, updatedAt, url: urlOf(id, issue), body };
}

function claimBody(worker: string, leaseUntil: string, head = 'none'): string {
  return `CLAIM stage=red worker=${worker} model=gpt-6-luna lease-until=${leaseUntil} step=in-red head=${head} run=${worker}@20261221T173253Z`;
}

function pull(number: number, author: string): PullFacts {
  return {
    number,
    title: `title of #${String(number)}`,
    url: `https://github.com/better-effect/effect/pull/${String(number)}`,
    author,
    draft: false,
    labels: [],
    headSHA: HEAD_FULL,
    updatedAt: '2026-12-21T18:48:00Z',
    body: 'text',
    closing: [],
    checks: [],
    verdict: undefined,
  };
}

function inputOf(
  comments: readonly BoardComment[],
  pulls: readonly PullFacts[] = [],
  questionsWaiting: number | undefined = 4,
): BoardInput {
  const pullsTotal = pulls.length;
  return {
    comments,
    pulls,
    issues: [],
    sweepLog: SWEEP_LOG,
    questionsWaiting,
    pullsTotal,
    now: NOW,
  };
}

const START_THREE = comment(
  9001,
  SWEEP_LOG,
  'valorkin',
  `CONTRIBUTE START ${START_AT} start=valorkin/mac@20261221T152551Z login=valorkin machine=mac prefix=hd slots=hd-worker-1:codex:gpt-6-luna,hd-worker-2:codex:gpt-6-luna,hd-worker-3:codex:gpt-6-luna`,
  START_AT,
);

const SCENE: readonly BoardComment[] = [
  START_THREE,
  comment(
    100,
    384,
    'valorkin',
    claimBody('valorkin/mac/hd-worker-1', '2026-12-21T19:21:48Z', HEAD_FULL),
    '2026-12-21T17:32:53Z',
    '2026-12-21T18:51:48Z',
  ),
  comment(
    101,
    385,
    'valorkin',
    claimBody('valorkin/mac/hd-worker-3', '2026-12-21T18:47:48Z'),
    '2026-12-21T17:28:00Z',
    '2026-12-21T18:17:48Z',
  ),
  comment(
    102,
    300,
    'viktoriialurie',
    claimBody('vl-luna-5', '2026-12-21T21:21:51Z'),
    '2026-12-21T16:01:33Z',
    '2026-12-21T18:51:59Z',
  ),
  comment(
    103,
    SWEEP_LOG,
    'valorkin',
    'JOB LEASE job=sweep holder=valorkin/mac/hd-sweep model=claude-opus-5-5 vendor=anthropic lease-until=2026-12-21T19:13:03Z run=valorkin/mac/hd-sweep@20261221T184500Z',
    '2026-12-21T18:45:00Z',
  ),
  comment(
    104,
    3060,
    'viktoriialurie',
    'TRACE worker=vl-luna-5 model=gpt-6-luna run=vl-luna-5@20261221T160133Z outcome=handed-off off-path=0 tokens=100 cost=0.5\nread: ',
    '2026-12-21T17:50:00Z',
  ),
  comment(
    105,
    3061,
    'valorkin',
    'TRACE worker=valorkin/mac/hd-worker-2 model=gpt-6-luna run=valorkin/mac/hd-worker-2@20261221T160133Z outcome=failed off-path=0 tokens=200 cost=1\nread: ',
    '2026-12-21T17:55:00Z',
  ),
];

function sceneState(): FactoryBoardState {
  return factoryBoardState(
    inputOf(SCENE, [pull(1, 'valorkin'), pull(2, 'viktoriialurie'), pull(3, 'alice')]),
  );
}

describe('factory board state and filter: unit tests generated from this BDD description: Given the comments of the repository and of its sweep log, the open pull requests, the count of questions that wait and an input clock, When the board state is built and filtered, Then the head counts the live runners, the slots that work, idle and expired, the open pulls, the questions and the comments that are skipped (FBM-21); a comment with no marker word, a marker with a missing field, an outcome that is not known, a start line with no login and a job that is not known never throw, and the head counts only the marker comments that the parser refuses with the link of the first (FBM-20); the contributor filter keeps the cards, the pulls, the total rows and the events of one login and keeps the jobs (FBM-19); a start line on another issue than the sweep log is ignored (FBM-26); the held issues are the issues with a live claim (FBM-25); the contributor filter also keeps the model counts of the rows of one login and the stop lines of the runners of that login, an empty login keeps all, an unknown login keeps none, and the model counts of the day equal the merged counts of the row models (FBM-34); the open pulls of the head are the count of GitHub when it is known and more than the listed pulls (FBM-30); the slot issues are the issues of the newest marker and of the newest TRACE of each worker (FBM-31); the state holds the runs of 24 hours, the sorted findings and the stage counts, and the contributors include the login of a run (FBM-37); the contributor filter keeps the runs and the findings of one login, keeps the findings that belong to no login, counts the stages of the kept pulls, an empty login keeps all and an unknown login keeps the findings of no login only (FBM-38); a claim under a runner that stopped is EXPIRED with the note, gives only D-02 and the run result left at stop with the clock before and after the end of its lease (FBM-39); a recent marker on the issue of an old PR gives no D-08 (FBM-40)', () => {
  it('[FBM-21] the head counts one live runner, the slots that work, idle and expired of every card, the open pulls, the questions that wait and no skipped comment (valid)', () => {
    const state = sceneState();
    expect(state.head).toStrictEqual({
      runnersLive: 1,
      slotsWork: 2,
      slotsIdle: 1,
      slotsExpired: 1,
      openPulls: 3,
      questionsWaiting: 4,
      skipped: 0,
      firstSkippedURL: undefined,
    });
    expect(state.runners.map((card) => [card.login, card.status])).toStrictEqual([
      ['valorkin', 'RUNS'],
      ['viktoriialurie', 'NO START LINE'],
    ]);
    expect(state.jobs.map((row) => row.holder)).toStrictEqual([
      'valorkin/mac/hd-sweep',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(state.pulls.map((row) => row.number)).toStrictEqual([1, 2, 3]);
    const unknown = factoryBoardState({ ...inputOf([], []), questionsWaiting: undefined });
    expect(unknown.head).toStrictEqual({
      runnersLive: 0,
      slotsWork: 0,
      slotsIdle: 0,
      slotsExpired: 0,
      openPulls: 0,
      questionsWaiting: undefined,
      skipped: 0,
      firstSkippedURL: undefined,
    });
  });

  it('[FBM-20] a comment with no marker word, a CLAIM with a missing field, an outcome that is not known, a start line with no login and a job that is not known do not throw, and the head counts the four refused marker comments with the link of the first (invalid and exceptional)', () => {
    const comments: readonly BoardComment[] = [
      comment(1, 5, 'valorkin', 'LGTM, thanks for the fix', '2026-12-21T10:00:00Z'),
      comment(2, 5, 'valorkin', 'CLAIMING this one soon', '2026-12-21T10:01:00Z'),
      comment(
        3,
        6,
        'valorkin',
        'CLAIM stage=red worker=w model=m step=in-red',
        '2026-12-21T10:02:00Z',
      ),
      comment(
        4,
        7,
        'valorkin',
        'TRACE worker=w model=m run=w@20261221T100000Z outcome=exploded off-path=0 tokens=1 cost=0',
        '2026-12-21T10:03:00Z',
      ),
      comment(
        5,
        SWEEP_LOG,
        'valorkin',
        'CONTRIBUTE START 2026-12-21T15:25:53Z start=x prefix=hd slots=a:codex:m',
        '2026-12-21T10:04:00Z',
      ),
      comment(
        6,
        SWEEP_LOG,
        'valorkin',
        'JOB LEASE job=Nap holder=a/b/c model=m vendor=v lease-until=2026-12-21T19:13:03Z run=none',
        '2026-12-21T10:05:00Z',
      ),
      comment(
        7,
        8,
        'valorkin',
        claimBody('valorkin/mac/hd-worker-1', '2026-12-21T19:21:48Z'),
        '2026-12-21T10:06:00Z',
      ),
    ];
    const state = factoryBoardState(inputOf(comments));
    expect(state.head.skipped).toBe(4);
    expect(state.head.firstSkippedURL).toBe(urlOf(3, 6));
    expect(state.runners).toStrictEqual([]);
    expect(state.jobs.map((row) => row.holder)).toStrictEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(skippedComments(comments).map((item) => item.id)).toStrictEqual([3, 4, 5, 6]);
    expect(skippedComments([])).toStrictEqual([]);
  });

  it('[FBM-19] the contributor filter keeps the cards, the pulls, the total rows and the events of one login, keeps the jobs and the list of contributors, and an empty or unknown login gives the whole board or empty lists (valid and exceptional)', () => {
    const state = sceneState();
    expect(state.contributors).toStrictEqual(['alice', 'valorkin', 'viktoriialurie']);
    const filtered = filterByContributor(state, 'valorkin');
    expect(filtered.runners.map((card) => card.login)).toStrictEqual(['valorkin']);
    expect(filtered.pulls.map((row) => row.author)).toStrictEqual(['valorkin']);
    expect(filtered.totals.rows.map((row) => row.login)).toStrictEqual(['valorkin']);
    expect(filtered.events.map((event) => event.author)).toStrictEqual([
      'valorkin',
      'valorkin',
      'valorkin',
      'valorkin',
    ]);
    expect(filtered.jobs).toStrictEqual(state.jobs);
    expect(filtered.contributors).toStrictEqual(state.contributors);
    expect(filterByContributor(state, undefined)).toStrictEqual(state);
    const nobody = filterByContributor(state, 'nobody');
    expect(nobody.runners).toStrictEqual([]);
    expect(nobody.pulls).toStrictEqual([]);
    expect(nobody.totals.rows).toStrictEqual([]);
    expect(nobody.events).toStrictEqual([]);
    expect(nobody.jobs).toStrictEqual(state.jobs);
  });

  it('[FBM-34] the contributor filter keeps the model counts of the rows of one login summed across its machines and the stops of the runners of that login only, an empty login keeps everything, an unknown login gives no model counts and no stops, and the day model counts equal the merged counts of the row models (valid and invalid)', () => {
    const trace = (id: number, worker: string, model: string, author: string): BoardComment =>
      comment(
        id,
        3070 + id,
        author,
        `TRACE worker=${worker} model=${model} run=${worker}@20261221T160133Z outcome=handed-off off-path=0 tokens=1 cost=0\nread: `,
        '2026-12-21T17:56:00Z',
      );
    const end = (id: number, login: string, machine: string, reason: string): BoardComment =>
      comment(
        id,
        SWEEP_LOG,
        login,
        `CONTRIBUTE END 2026-12-21T18:00:00Z start=${login}/${machine}@${String(id)} login=${login} machine=${machine} reason=${reason} runs=1 outcomes=none live-claims=none`,
        '2026-12-21T18:00:00Z',
      );
    const extra = [
      trace(110, 'valorkin/mac/hd-worker-1', 'grok-4.7', 'valorkin'),
      trace(111, 'valorkin/linux/hd-worker-1', 'gpt-6-luna', 'valorkin'),
      end(112, 'valorkin', 'mac', 'cap'),
      end(113, 'valorkin', 'linux', 'drain'),
      end(114, 'viktoriialurie', 'mac', 'crash'),
      end(115, 'alice', 'mac', 'cap'),
      end(116, 'valorkin2', 'mac', 'cap'),
    ];
    const state = factoryBoardState(inputOf([...SCENE, ...extra]));
    expect(state.totals.byModel).toStrictEqual([
      ['gpt-6-luna', 3],
      ['grok-4.7', 1],
    ]);
    expect(state.totals.byModel).toStrictEqual(
      mergedCounts(state.totals.rows.flatMap((row) => row.models)),
    );
    expect(state.totals.stops.map((stop) => stop.runner)).toStrictEqual([
      'alice/mac',
      'valorkin/linux',
      'valorkin/mac',
      'valorkin2/mac',
      'viktoriialurie/mac',
    ]);
    const filtered = filterByContributor(state, 'valorkin');
    expect(filtered.totals.byModel).toStrictEqual([
      ['gpt-6-luna', 2],
      ['grok-4.7', 1],
    ]);
    expect(filtered.totals.stops.map((stop) => stop.runner)).toStrictEqual([
      'valorkin/linux',
      'valorkin/mac',
    ]);
    expect(filterByContributor(state, '').totals).toStrictEqual(state.totals);
    const nobody = filterByContributor(state, 'nobody');
    expect(nobody.totals.byModel).toStrictEqual([]);
    expect(nobody.totals.stops).toStrictEqual([]);
    expect(nobody.totals.rows).toStrictEqual([]);
  });

  it('[FBM-26] a CONTRIBUTE START line on another issue than the sweep log is ignored, so it gives no card (invalid)', () => {
    const elsewhere = comment(9002, 999, 'valorkin', START_THREE.body, START_AT);
    expect(factoryBoardState(inputOf([elsewhere])).runners).toStrictEqual([]);
    expect(
      factoryBoardState(inputOf([START_THREE])).runners.map((card) => card.login),
    ).toStrictEqual(['valorkin']);
  });

  it('[FBM-25] the held issues are the issues with a live claim in ascending order with no repeat, and the marked comments keep the comment next to its parsed marker and drop a comment with no marker (valid and exceptional)', () => {
    const live = (id: number, issue: number, worker: string): BoardComment =>
      comment(
        id,
        issue,
        'valorkin',
        claimBody(worker, '2026-12-21T19:21:48Z'),
        '2026-12-21T17:32:53Z',
        '2026-12-21T18:40:00Z',
      );
    const released = comment(
      204,
      500,
      'valorkin',
      'RELEASED stage=red worker=valorkin/mac/hd-worker-3 lease-until=none reason=done run=valorkin/mac/hd-worker-3@20261221T173253Z',
      '2026-12-21T18:00:00Z',
    );
    const plain = comment(206, 384, 'valorkin', 'a plain comment', '2026-12-21T18:30:00Z');
    const comments = [
      live(201, 3060, 'valorkin/mac/hd-worker-1'),
      live(202, 384, 'valorkin/mac/hd-worker-2'),
      live(203, 500, 'valorkin/mac/hd-worker-3'),
      released,
      comment(
        205,
        600,
        'valorkin',
        claimBody('valorkin/mac/hd-worker-4', '2026-12-21T18:47:48Z'),
        '2026-12-21T17:00:00Z',
      ),
      plain,
    ];
    expect(heldIssues(comments, NOW)).toStrictEqual([384, 3060]);
    expect(heldIssues([], NOW)).toStrictEqual([]);
    const claim = comment(
      100,
      384,
      'valorkin',
      claimBody('valorkin/mac/hd-worker-1', '2026-12-21T19:21:48Z', HEAD_FULL),
      '2026-12-21T17:32:53Z',
      '2026-12-21T18:51:48Z',
    );
    expect(markedComments([claim, plain])).toStrictEqual([
      {
        comment: claim,
        marker: {
          kind: 'claim',
          stage: 'red',
          worker: 'valorkin/mac/hd-worker-1',
          model: 'gpt-6-luna',
          leaseUntil: '2026-12-21T19:21:48Z',
          step: 'in-red',
          head: HEAD_FULL,
          run: 'valorkin/mac/hd-worker-1@20261221T173253Z',
          id: 100,
          createdAt: '2026-12-21T17:32:53Z',
          editedAt: '2026-12-21T18:51:48Z',
        },
      },
    ]);
  });

  it('[FBM-30] the open pulls of the head are the pullsTotal of the input when it is given and higher than the listed pulls, and unknown when it is not given, because no read of the pull requests has happened (valid and exceptional)', () => {
    const listed = [pull(1, 'valorkin'), pull(2, 'alice')];
    expect(factoryBoardState(inputOf([], listed)).head.openPulls).toBe(2);
    const unread: BoardInput = {
      comments: [],
      pulls: listed,
      issues: [],
      sweepLog: SWEEP_LOG,
      questionsWaiting: 4,
      now: NOW,
    };
    expect(factoryBoardState(unread).head.openPulls).toBeUndefined();
    expect(factoryBoardState({ ...inputOf([], listed), pullsTotal: 130 }).head.openPulls).toBe(130);
    expect(factoryBoardState({ ...inputOf([], listed), pullsTotal: 2 }).head.openPulls).toBe(2);
  });

  it('[FBM-31] the slot issues are the issues of the newest marker and of the newest TRACE of each worker in ascending order with no repeat, and a comment with no marker adds none (valid and exceptional)', () => {
    const trace = (id: number, issue: number, worker: string, at: string): BoardComment =>
      comment(
        id,
        issue,
        'valorkin',
        `TRACE worker=${worker} model=gpt-6-luna run=${worker}@20261221T130000Z outcome=completed off-path=0 tokens=1 cost=0\nread: `,
        at,
      );
    const comments = [
      comment(
        1,
        500,
        'valorkin',
        claimBody('vl-luna-1', '2026-12-21T17:00:00Z'),
        '2026-12-21T16:00:00Z',
      ),
      trace(2, 600, 'vl-luna-2', '2026-12-21T14:00:00Z'),
      comment(
        3,
        601,
        'valorkin',
        'RELEASED stage=red worker=vl-luna-2 lease-until=none reason=handoff run=none',
        '2026-12-21T14:39:00Z',
      ),
      comment(4, 700, 'valorkin', 'a text with no marker', '2026-12-21T14:39:00Z'),
      trace(5, 600, 'vl-luna-3', '2026-12-21T14:40:00Z'),
    ];
    expect(slotIssues(comments)).toStrictEqual([500, 600, 601]);
    expect(slotIssues([])).toStrictEqual([]);
  });

  it('[FBM-37] the state holds the runs of 24 hours with the newest start first, the findings sorted by level and rule, and the stage counts, and the contributors include the login of a run that has no other row (valid)', () => {
    const state = sceneState();
    expect(state.runs.map((row) => row.key)).toStrictEqual([
      'valorkin/mac/hd-worker-1@20261221T173253Z',
      'valorkin/mac/hd-worker-3@20261221T173253Z',
      'vl-luna-5@20261221T173253Z',
      'valorkin/mac/hd-worker-2@20261221T160133Z',
      'vl-luna-5@20261221T160133Z',
    ]);
    expect(state.findings.map((item) => [item.rule, item.login])).toStrictEqual([
      ['D-10', 'valorkin'],
      ['D-10', 'viktoriialurie'],
      ['D-10', 'alice'],
      ['D-16', 'viktoriialurie'],
    ]);
    expect(state.stages.find((row) => row.stage === 'no stage')).toStrictEqual({
      stage: 'no stage',
      open: 3,
      held: 0,
      failing: 0,
      oldest: '2026-12-21T18:48:00Z',
    });
    const quiet = comment(
      120,
      390,
      'dora',
      claimBody('dora/mac/hd-worker-1', '2026-12-21T19:21:48Z'),
      '2026-12-20T17:00:00Z',
      '2026-12-21T18:00:00Z',
    );
    const later = factoryBoardState(inputOf([...SCENE, quiet]));
    expect(later.runs.map((row) => row.login)).toContain('dora');
    expect(later.contributors).toContain('dora');
    expect(later.events.map((event) => event.author)).not.toContain('dora');
  });

  it('[FBM-38] the contributor filter keeps the runs and the findings of one login and the findings of no login, counts the stages of the kept pulls, keeps all for an empty login, and an unknown login keeps the findings of no login only (valid and invalid)', () => {
    const refused = comment(
      130,
      6,
      'valorkin',
      'CLAIM stage=red worker=w model=m step=in-red',
      '2026-12-21T10:02:00Z',
    );
    const state = factoryBoardState(
      inputOf(
        [...SCENE, refused],
        [pull(1, 'valorkin'), pull(2, 'viktoriialurie'), pull(3, 'alice')],
      ),
    );
    expect(state.findings.map((item) => item.rule)).toStrictEqual([
      'D-10',
      'D-10',
      'D-10',
      'D-16',
      'D-17',
    ]);
    const mine = filterByContributor(state, 'valorkin');
    expect(mine.runs.map((row) => row.login)).toStrictEqual(['valorkin', 'valorkin', 'valorkin']);
    expect(mine.findings.map((item) => item.rule)).toStrictEqual(['D-10', 'D-17']);
    expect(mine.findings.at(0)?.login).toBe('valorkin');
    expect(mine.stages.find((row) => row.stage === 'no stage')?.open).toBe(1);
    const alice = filterByContributor(state, 'alice');
    expect(alice.runs).toStrictEqual([]);
    expect(alice.findings.map((item) => [item.rule, item.login])).toStrictEqual([
      ['D-10', 'alice'],
      ['D-17', undefined],
    ]);
    expect(filterByContributor(state, '')).toStrictEqual(state);
    expect(filterByContributor(state, undefined)).toStrictEqual(state);
    const nobody = filterByContributor(state, 'nobody');
    expect(nobody.runs).toStrictEqual([]);
    expect(nobody.findings.map((item) => item.rule)).toStrictEqual(['D-17']);
    expect(nobody.stages.every((row) => row.open === 0)).toBe(true);
  });
  it('[FBM-39] a claim under a runner that stopped gives the row EXPIRED with the note, only the finding D-02 (no D-01), and the run result left at stop, with the clock before the end of the lease and 8 minutes after it (valid)', () => {
    const worker = 'valorkin/mac/hd-worker-1';
    const lines = [
      comment(
        1,
        SWEEP_LOG,
        'valorkin',
        `CONTRIBUTE START ${START_AT} start=valorkin/mac@20261221T152551Z login=valorkin machine=mac prefix=hd slots=hd-worker-1:codex:gpt-6-luna`,
        START_AT,
      ),
      comment(
        2,
        384,
        'valorkin',
        claimBody(worker, '2026-12-21T18:30:00Z'),
        '2026-12-21T17:32:53Z',
        '2026-12-21T17:50:00Z',
      ),
      comment(
        3,
        SWEEP_LOG,
        'valorkin',
        'CONTRIBUTE END 2026-12-21T18:00:00Z start=valorkin/mac@20261221T152551Z login=valorkin machine=mac reason=cap runs=3 outcomes=none live-claims=none',
        '2026-12-21T18:00:00Z',
      ),
    ];
    for (const clock of ['2026-12-21T18:20:00Z', '2026-12-21T18:38:00Z']) {
      const state = factoryBoardState({
        ...inputOf(lines, [pull(1, 'valorkin')]),
        now: Date.parse(clock),
      });
      const row = state.runners.at(0)?.rows.at(0);
      expect(row, clock).toMatchObject({
        status: 'EXPIRED',
        note: 'claim left at stop',
        issue: 384,
      });
      expect(
        state.findings.map((item) => item.rule).filter((rule) => rule !== 'D-10'),
        clock,
      ).toStrictEqual(['D-02']);
      const [run] = state.runs;
      expect(run?.result, clock).toBe('left at stop');
      expect(run?.endedAt, clock).toBe(Date.parse('2026-12-21T18:00:00Z'));
    }
  });

  it('[FBM-40] a recent TRACE on the issue of an old PR gives no D-08, an old TRACE or no marker gives one, and the PR row keeps the time of its newest marker (valid and invalid)', () => {
    const waiting: PullFacts = {
      ...pull(7, 'valorkin'),
      updatedAt: '2026-12-21T09:00:00Z',
      closing: [{ number: 500, title: 'issue', labels: ['stage:code-review'] }],
    };
    const traceAt = (at: string): BoardComment =>
      comment(
        50,
        500,
        'valorkin',
        'TRACE worker=valorkin/mac/hd-worker-1 model=gpt-6-luna run=valorkin/mac/hd-worker-1@20261221T150000Z outcome=handed-off off-path=0 tokens=1 cost=1\nread: ',
        at,
      );
    const rules = (comments: readonly BoardComment[]): readonly string[] =>
      factoryBoardState(inputOf(comments, [waiting])).findings.map((item) => item.rule);
    expect(rules([])).toStrictEqual(['D-08']);
    expect(rules([traceAt('2026-12-21T17:50:00Z')])).toStrictEqual([]);
    expect(rules([traceAt('2026-12-21T08:00:00Z')])).toStrictEqual(['D-08']);
    const state = factoryBoardState(inputOf([traceAt('2026-12-21T17:50:00Z')], [waiting]));
    expect(state.pulls.at(0)?.markerAt).toBe('2026-12-21T17:50:00Z');
    expect(factoryBoardState(inputOf([], [waiting])).pulls.at(0)).not.toHaveProperty('markerAt');
  });
});

describe('review analytics', () => {
  const make = (id: number, body: string, pr = false): BoardComment => {
    const at = new Date(NOW - (10 - id) * 60000).toISOString();
    const entry = comment(id, pr ? 55 : 12, 'owner', body, at);
    return {
      ...entry,
      trusted: true,
      url: pr ? entry.url.replace('/issues/', '/pull/') : entry.url,
    };
  };
  const verdict =
    'VERDICT: CHANGES_REQUESTED\nROUND: 1\nstage=code-review reviewer=one sha=abc\nReview source: #12\n';
  it('connects a closed pull to the original stage, records the first miss and links the proof', () => {
    const review = make(2, `${verdict}FINDING #12/F1 critical | src/a.ts | avoid data loss`, true);
    const ready = make(1, 'GREEN READY round=1 worker=two model=x sha=abc\nAuthor prompt: base');
    const fix = make(
      3,
      'GREEN READY round=2 worker=two model=x sha=def\nPROPOSE #12/F1 repair | changed the write',
    );
    const pass = make(
      4,
      `${verdict
        .replace('CHANGES_REQUESTED', 'APPROVED')
        .replace('ROUND: 1', 'ROUND: 2')}VERIFY #12/F1 resolved | reproduced`,
      true,
    );
    const { reviewAnalytics: a } = factoryBoardState(inputOf([pass, fix, review, ready]));
    expect(a?.findings).toMatchObject([{ id: '#12/F1', status: 'resolved' }]);
    expect(a?.cohorts).toMatchObject([
      {
        stage: 'code-review',
        revision: 'base',
        first: 0,
        firstSeen: 1,
        approved: 1,
        rounds: 2,
        minutes: 3,
        timed: 1,
      },
    ]);
  });
  it('joins historical handoffs by unique revision only and counts trusted verdicts hourly', () => {
    const sha = 'a'.repeat(40);
    const ready = make(1, `GREEN READY round=1 worker=x sha=${sha}\nAuthor prompt: base`);
    const review = make(2, verdict.split('Review source')[0]?.replace('abc', sha) ?? '', true);
    const stats = (notes: BoardComment[]) =>
      factoryBoardState(inputOf([...notes, review])).reviewAnalytics;
    expect(stats([ready])?.cohorts).toMatchObject([{ revision: 'base' }]);
    expect(stats([ready, { ...ready, issue: 98 }])?.cohorts).toMatchObject([
      { revision: 'unknown' },
    ]);
    expect(stats([ready, { ...review, trusted: false }])?.hourly.at(-1)).toEqual({
      approved: 0,
      requested: 1,
    });
  });
  it('keeps a review separate when a PR body conflicts with the trusted source', () => {
    const ready = {
      ...make(1, 'GREEN READY round=1 worker=x sha=abc\nAuthor prompt: base'),
      issue: 48,
    };
    const pr = { ...pull(55, 'someone'), body: 'Closes #48' };
    const a = factoryBoardState(inputOf([ready, make(2, verdict, true)], [pr])).reviewAnalytics;
    expect(a?.cohorts).toMatchObject([{ revision: 'unknown' }]);
  });
  it('joins plan handoffs without a commit', () => {
    const ready = make(1, 'PLAN READY round=1 planner=x\nAuthor prompt: base');
    const review = make(2, 'VERDICT: APPROVED\nROUND: 1\nstage=plan-review reviewer=y sha=-');
    expect(factoryBoardState(inputOf([ready, review])).reviewAnalytics?.cohorts).toMatchObject([
      { minutes: 1, revision: 'base' },
    ]);
  });
  it('attributes the reviewed revision only and ignores fenced examples', () => {
    const old = make(1, 'GREEN READY round=1 worker=x sha=def\nAuthor prompt: base');
    const fresh = make(2, 'GREEN READY round=1 worker=x sha=abc\n~~~\nAuthor prompt: base\n~~~');
    const review = make(3, verdict.replace('CHANGES_REQUESTED', 'APPROVED'), true);
    expect(factoryBoardState(inputOf([old, fresh, review])).reviewAnalytics?.cohorts).toMatchObject(
      [{ minutes: 1, revision: 'unknown' }],
    );
  });
  it('counts distinct regression issues from visible reports', () => {
    const header = `LEARNING REPORT ${'a'.repeat(64)}\n~~~\nEvidence: sample\n~~~\n`;
    const report = make(
      2,
      `${header}Evidence: actual\nPost-merge regression: #12 proof\nPost-merge regression: #13 proof\nPost-merge regression: #12 proof`,
    );
    const a = factoryBoardState({
      ...inputOf([make(1, header), report]),
      truncated: true,
    }).reviewAnalytics;
    expect(a?.reports).toMatchObject([{ evidence: 'Evidence: actual' }]);
    expect(a?.regressions).toHaveLength(2);
    expect(a?.truncated).toBe(true);
  });
  it('attributes each trace to its trusted thread even on a shared run', () => {
    const trace =
      'TRACE worker=valorkin/mac/hd-worker-1 model=gpt-6-luna run=valorkin/mac/hd-worker-1@20261221T150000Z outcome=handed-off off-path=0 tokens=100 cost=1\nread: ';
    const fake = { ...make(1, trace), trusted: false, issue: 99 };
    const flow = {
      opened: 1,
      closed: 1,
      p3: 0,
      oldest: undefined,
      since: START_AT,
      completed: [12],
      totalCompleted: 1,
    };
    const a = factoryBoardState({ ...inputOf([fake, make(2, trace)]), flow }).reviewAnalytics;
    expect(a?.tokens).toBe(100);
  });
  it('keeps untrusted and incomplete reviews outside first round totals and shows missing telemetry', () => {
    const prior = make(1, verdict.replace('ROUND: 1', 'ROUND: 3'), true);
    const report = make(
      2,
      `LEARNING REPORT ${'a'.repeat(64)}\nEvidence: prior cases\nCause: missing assertion\n~~~\nCause: example\n~~~`,
    );
    const flow = {
      opened: 5,
      closed: 3,
      p3: 2,
      oldest: START_AT,
      since: START_AT,
      completed: [12],
      totalCompleted: 1,
    };
    const { reviewAnalytics: a } = factoryBoardState({
      ...inputOf([
        prior,
        { ...make(3, verdict, true), trusted: false },
        report,
        make(4, 'Follow-up filed: #56 (related to #88)'),
      ]),
      flow,
    });
    expect(a?.cohorts).toMatchObject([{ revision: 'unknown', firstSeen: 0, incomplete: 1 }]);
    expect(a?.causes).toEqual([['missing assertion', 1]]);
    expect(a?.filings).toBe(1);
    expect(a?.metered).toBe(0);
  });
});
