import { describe, expect, it } from '@rstest/core';
import { markedComments, runnerCards } from '../src/index.ts';
import type { BoardComment, IssueFacts, RunnerCard, SlotRow } from '../src/index.ts';

const NOW = Date.parse('2026-12-21T18:52:00Z');
const SWEEP_LOG = 3050;
const START_AT = '2026-12-21T15:25:53Z';
const START_ID = 'valorkin/mac@20261221T152553Z';
const FOUR_SLOTS =
  'hd-worker-1:codex:gpt-6-luna,hd-worker-2:codex:gpt-6-luna,hd-worker-3:codex:gpt-6-luna,hd-worker-4:grok:grok-4.7';
const ONE_SLOT = 'hd-worker-1:codex:gpt-6-luna';
const HEAD_FULL = '7bf2a9e2c588324a513bdacaaf0ddf9e795308e4';
const ISSUES: readonly IssueFacts[] = [
  { number: 384, title: 'feat(lint): the rule x', labels: ['stage:red'] },
  { number: 3060, title: 'chore(sync): the sync pack', labels: ['stage:red-review'] },
  { number: 300, title: 'docs(wire): the page', labels: [] },
];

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

function startBody(
  at: string,
  login: string,
  machine: string,
  slots: string,
  beat?: string,
): string {
  const startID = `${login}/${machine}@${at.replaceAll(/[-:]/gu, '')}`;
  const tail = beat === undefined ? '' : ` beat=${beat}`;
  return `CONTRIBUTE START ${at} start=${startID} login=${login} machine=${machine} prefix=hd slots=${slots}${tail}`;
}

function endBody(at: string, startID: string, login: string, machine: string): string {
  return `CONTRIBUTE END ${at} start=${startID} login=${login} machine=${machine} reason=cap runs=50 outcomes=handed-off:40,failed:5,completed:3,blocked:2 live-claims=none`;
}

function claimBody(
  worker: string,
  leaseUntil: string,
  step: string,
  head: string,
  run: string,
  stage = 'red',
): string {
  return `CLAIM stage=${stage} worker=${worker} model=gpt-6-luna lease-until=${leaseUntil} step=${step} head=${head} run=${run}`;
}

function traceBody(worker: string, outcome: string): string {
  return `TRACE worker=${worker} model=gpt-6-luna run=${worker}@20261221T173253Z outcome=${outcome} off-path=0 tokens=3352368 cost=0\nread: \nself-check: clean`;
}

function releasedBody(worker: string, reason: string): string {
  return `RELEASED stage=red worker=${worker} lease-until=none reason=${reason} run=${worker}@20261221T201943Z`;
}

function jobLeaseBody(holder: string, leaseUntil: string): string {
  return `JOB LEASE job=sweep holder=${holder} model=claude-opus-5-5 vendor=anthropic lease-until=${leaseUntil} run=${holder}@20261221T184500Z`;
}

function cardsOf(comments: readonly BoardComment[], now: number = NOW): readonly RunnerCard[] {
  const sweep = comments.filter((item) => item.issue === SWEEP_LOG);
  return runnerCards(markedComments(comments), sweep, ISSUES, now);
}

function cardOf(comments: readonly BoardComment[], login: string): RunnerCard | undefined {
  return cardsOf(comments).find((card) => card.login === login);
}

function rowOf(card: RunnerCard | undefined, slot: string): SlotRow | undefined {
  return card?.rows.find((row) => row.slot === slot);
}

function cardFor(
  at: string,
  beat: string | undefined,
  extra: readonly BoardComment[] = [],
): RunnerCard | undefined {
  const start = comment(
    9001,
    SWEEP_LOG,
    'valorkin',
    startBody(at, 'valorkin', 'mac', ONE_SLOT, beat),
    at,
  );
  return cardOf([start, ...extra], 'valorkin');
}

const START_FOUR = comment(
  9001,
  SWEEP_LOG,
  'valorkin',
  startBody(START_AT, 'valorkin', 'mac', FOUR_SLOTS),
  START_AT,
);
const CLAIM_ONE = comment(
  100,
  384,
  'valorkin',
  claimBody(
    'valorkin/mac/hd-worker-1',
    '2026-12-21T19:21:48Z',
    'in-red',
    HEAD_FULL,
    'valorkin/mac/hd-worker-1@20261221T173253Z',
  ),
  '2026-12-21T17:32:53Z',
  '2026-12-21T18:51:48Z',
);
const TRACE_TWO = comment(
  101,
  3060,
  'valorkin',
  traceBody('valorkin/mac/hd-worker-2', 'handed-off'),
  '2026-12-21T18:24:55Z',
);
const TRACE_BEFORE_START = comment(
  103,
  3060,
  'valorkin',
  traceBody('valorkin/mac/hd-worker-3', 'failed'),
  '2026-12-21T15:00:00Z',
);
const CLAIM_FOUR = comment(
  102,
  3060,
  'valorkin',
  claimBody(
    'valorkin/mac/hd-worker-4',
    '2026-12-21T18:47:48Z',
    'review-tests',
    'none',
    'valorkin/mac/hd-worker-4@20261221T172800Z',
    'red-review',
  ),
  '2026-12-21T17:28:00Z',
  '2026-12-21T18:17:48Z',
);
const SCENE: readonly BoardComment[] = [
  START_FOUR,
  CLAIM_ONE,
  TRACE_TWO,
  TRACE_BEFORE_START,
  CLAIM_FOUR,
];

const ROW_ONE: SlotRow = {
  slot: 'hd-worker-1',
  agentID: 'valorkin/mac/hd-worker-1',
  harness: 'codex',
  model: 'gpt-6-luna',
  status: 'WORKS',
  issue: 384,
  title: 'feat(lint): the rule x',
  stage: 'red',
  step: 'in-red',
  head: '7bf2a9e',
  leaseUntil: '2026-12-21T19:21:48Z',
  runStartedAt: Date.parse('2026-12-21T17:32:53Z'),
  markerURL: urlOf(100, 384),
};

describe('factory board runners: unit tests generated from this BDD description: Given the comments of one repository and of its sweep log with CONTRIBUTE START, CONTRIBUTE END, JOB LEASE, CLAIM, RELEASED and TRACE lines and an input clock, When the runner cards are built, Then a start line with no end line and a live claim is the card "valorkin / mac" that RUNS with one row for each slot (FBM-01); a claim whose lease is past is EXPIRED (FBM-02); a slot whose newest marker is a RELEASED or TRACE is IDLE with its last item, and a slot with no marker since the start is IDLE "no run yet" (FBM-03); the newest marker is chosen by the update time of its comment (FBM-04); a start that is old, has no live lease and has no end line is NO STOP LINE, and a young start is RUNS (FBM-05); a fresh beat is RUNS and a stale beat is NO STOP LINE (FBM-22); a live job lease of the runner is RUNS (FBM-23); an end line gives STOPPED with its reason, runs and outcomes, and a claim under it is EXPIRED with "claim left at stop" whether its lease is live or past (FBM-06); a slot with :not-started is NOT STARTED and a slot with :job is JOB (FBM-07); an old worker id with no slash is a card "<author> / machine unknown" with harness "unknown" and no start line (FBM-08); one card is shown for each login and machine pair, an end older than 24 hours gives no card, and the cards are ordered with RUNS first and then by start time (FBM-09); an old worker id belongs to the author of its CLAIM and TRACE lines and a lease-expired release written by another author joins the worker that it names (FBM-27); an IDLE row takes the item of the newest TRACE only when it is the newest marker or has the run of the newest marker (FBM-28); a start created more than 7 days ago keeps its card while it is updated, and an older open start gives the card when the newest start ended more than 24 hours ago (FBM-29); an IDLE row carries the creation time of its item comment as lastAt, taken from the TRACE or the RELEASED that gives the item and not from its update time, and a WORKS, EXPIRED or no-run row has none (FBM-32)', () => {
  it('[FBM-01] a start line with four slots, no end line and a live claim is the card valorkin / mac with status RUNS and four rows, and hd-worker-1 WORKS on #384 with stage, step, 7-character head, lease and run start (valid)', () => {
    const card = cardOf(SCENE, 'valorkin');
    expect(card).toMatchObject({
      login: 'valorkin',
      machine: 'mac',
      status: 'RUNS',
      startID: START_ID,
      prefix: 'hd',
      startedAt: START_AT,
    });
    expect(card?.lastSign).toBeUndefined();
    expect(card?.stop).toBeUndefined();
    expect(card?.rows.map((row) => [row.slot, row.status])).toStrictEqual([
      ['hd-worker-1', 'WORKS'],
      ['hd-worker-2', 'IDLE'],
      ['hd-worker-3', 'IDLE'],
      ['hd-worker-4', 'EXPIRED'],
    ]);
    expect(rowOf(card, 'hd-worker-1')).toStrictEqual(ROW_ONE);
  });

  it('[FBM-02] a CLAIM whose lease is in the past is EXPIRED with its stage, step and a lease that stays in the row, and a head of none is left out (valid)', () => {
    expect(rowOf(cardOf(SCENE, 'valorkin'), 'hd-worker-4')).toStrictEqual({
      slot: 'hd-worker-4',
      agentID: 'valorkin/mac/hd-worker-4',
      harness: 'grok',
      model: 'grok-4.7',
      status: 'EXPIRED',
      issue: 3060,
      title: 'chore(sync): the sync pack',
      stage: 'red-review',
      step: 'review-tests',
      leaseUntil: '2026-12-21T18:47:48Z',
      runStartedAt: Date.parse('2026-12-21T17:28:00Z'),
      markerURL: urlOf(102, 3060),
    });
  });

  it('[FBM-03] a slot whose newest marker is a TRACE is IDLE with the issue and outcome, a RELEASED with no TRACE gives the issue and reason, and a marker from before the start line is ignored (valid and exceptional)', () => {
    const card = cardOf(SCENE, 'valorkin');
    expect(rowOf(card, 'hd-worker-2')).toStrictEqual({
      slot: 'hd-worker-2',
      agentID: 'valorkin/mac/hd-worker-2',
      harness: 'codex',
      model: 'gpt-6-luna',
      status: 'IDLE',
      issue: 3060,
      title: 'chore(sync): the sync pack',
      outcome: 'handed-off',
      lastAt: '2026-12-21T18:24:55Z',
      markerURL: urlOf(101, 3060),
    });
    expect(rowOf(card, 'hd-worker-3')).toStrictEqual({
      slot: 'hd-worker-3',
      agentID: 'valorkin/mac/hd-worker-3',
      harness: 'codex',
      model: 'gpt-6-luna',
      status: 'IDLE',
      note: 'no run yet',
    });
    const released = comment(
      104,
      384,
      'valorkin',
      releasedBody('valorkin/mac/hd-worker-3', 'handoff'),
      '2026-12-21T18:00:00Z',
    );
    expect(rowOf(cardOf([...SCENE, released], 'valorkin'), 'hd-worker-3')).toStrictEqual({
      slot: 'hd-worker-3',
      agentID: 'valorkin/mac/hd-worker-3',
      harness: 'codex',
      model: 'gpt-6-luna',
      status: 'IDLE',
      issue: 384,
      title: 'feat(lint): the rule x',
      outcome: 'handoff',
      lastAt: '2026-12-21T18:00:00Z',
      markerURL: urlOf(104, 384),
    });
  });

  it('[FBM-04] the newest marker is chosen by the update time of the comment, so a beat-edited CLAIM wins over a later-created TRACE, a later update of the TRACE wins over the CLAIM, and an equal update time goes to the higher comment id (valid and exceptional)', () => {
    const start = comment(
      9001,
      SWEEP_LOG,
      'valorkin',
      startBody(START_AT, 'valorkin', 'mac', ONE_SLOT),
      START_AT,
    );
    const trace = (id: number, updatedAt: string): BoardComment =>
      comment(
        id,
        384,
        'valorkin',
        traceBody('valorkin/mac/hd-worker-1', 'handed-off'),
        '2026-12-21T18:00:00Z',
        updatedAt,
      );
    const claim = (id: number, updatedAt: string): BoardComment =>
      comment(
        id,
        384,
        'valorkin',
        claimBody(
          'valorkin/mac/hd-worker-1',
          '2026-12-21T19:21:48Z',
          'in-red',
          'none',
          'valorkin/mac/hd-worker-1@20261221T173253Z',
        ),
        '2026-12-21T17:32:53Z',
        updatedAt,
      );
    const statusOf = (items: readonly BoardComment[]): string | undefined =>
      rowOf(cardOf([start, ...items], 'valorkin'), 'hd-worker-1')?.status;
    expect(statusOf([claim(110, '2026-12-21T18:51:48Z'), trace(111, '2026-12-21T18:00:00Z')])).toBe(
      'WORKS',
    );
    expect(statusOf([claim(110, '2026-12-21T18:00:00Z'), trace(111, '2026-12-21T18:51:50Z')])).toBe(
      'IDLE',
    );
    expect(statusOf([claim(120, '2026-12-21T18:30:00Z'), trace(121, '2026-12-21T18:30:00Z')])).toBe(
      'IDLE',
    );
    expect(statusOf([claim(125, '2026-12-21T18:30:00Z'), trace(121, '2026-12-21T18:30:00Z')])).toBe(
      'WORKS',
    );
  });

  it('[FBM-05] a start that is older than 30 minutes with no end line and no live lease is NO STOP LINE with its last sign, a start younger than 30 minutes is RUNS, and a start of exactly 30 minutes is NO STOP LINE (valid and exceptional)', () => {
    const old = cardFor('2026-12-21T18:15:00Z', undefined);
    expect(old?.status).toBe('NO STOP LINE');
    expect(old?.lastSign).toBe('2026-12-21T18:15:00Z');
    expect(cardFor('2026-12-21T18:30:00Z', undefined)?.status).toBe('RUNS');
    expect(cardFor('2026-12-21T18:22:00Z', undefined)?.status).toBe('NO STOP LINE');
  });

  it('[FBM-22] a fresh beat is RUNS, a beat of 10 minutes or more is NO STOP LINE with the beat as its last sign, and a stale beat stays NO STOP LINE with a live claim, whose update time is the last sign (valid and exceptional)', () => {
    const fresh = cardFor(START_AT, '2026-12-21T18:48:00Z');
    expect(fresh?.status).toBe('RUNS');
    expect(fresh?.lastSign).toBeUndefined();
    const stale = cardFor(START_AT, '2026-12-21T18:30:00Z');
    expect(stale?.status).toBe('NO STOP LINE');
    expect(stale?.lastSign).toBe('2026-12-21T18:30:00Z');
    expect(cardFor(START_AT, '2026-12-21T18:42:00Z')?.status).toBe('NO STOP LINE');
    const claim = comment(
      130,
      384,
      'valorkin',
      claimBody(
        'valorkin/mac/hd-worker-1',
        '2026-12-21T19:21:48Z',
        'in-red',
        'none',
        'valorkin/mac/hd-worker-1@20261221T173253Z',
      ),
      '2026-12-21T17:32:53Z',
      '2026-12-21T18:51:00Z',
    );
    const withClaim = cardFor(START_AT, '2026-12-21T18:30:00Z', [claim]);
    expect(withClaim?.status).toBe('NO STOP LINE');
    expect(withClaim?.lastSign).toBe('2026-12-21T18:51:00Z');
    expect(withClaim?.rows.map((row) => row.status)).toStrictEqual(['WORKS']);
  });

  it('[FBM-23] a start with no beat and no claim is RUNS while a live JOB LEASE has a holder that starts with login/machine/, and NO STOP LINE when the holder is another runner (valid and invalid)', () => {
    const own = comment(
      131,
      SWEEP_LOG,
      'valorkin',
      jobLeaseBody('valorkin/mac/hd-sweep', '2026-12-21T19:13:03Z'),
      '2026-12-21T18:45:00Z',
    );
    expect(cardFor('2026-12-21T17:00:00Z', undefined, [own])?.status).toBe('RUNS');
    const foreign = comment(
      132,
      SWEEP_LOG,
      'bob',
      jobLeaseBody('bob/linux/hd-sweep', '2026-12-21T19:13:03Z'),
      '2026-12-21T18:45:00Z',
    );
    expect(cardFor('2026-12-21T17:00:00Z', undefined, [foreign])?.status).toBe('NO STOP LINE');
  });

  it('[FBM-06] a start line with an end line is STOPPED with the reason, time, runs and outcomes of the end line, a claim under it, with a live or a past lease, is EXPIRED with the note "claim left at stop", and every other slot is STOPPED (valid)', () => {
    const end = comment(
      9002,
      SWEEP_LOG,
      'valorkin',
      endBody('2026-12-21T18:40:00Z', START_ID, 'valorkin', 'mac'),
      '2026-12-21T18:40:00Z',
    );
    const stoppedClaim = comment(
      140,
      384,
      'valorkin',
      claimBody(
        'valorkin/mac/hd-worker-1',
        '2026-12-21T19:21:48Z',
        'in-red',
        HEAD_FULL,
        'valorkin/mac/hd-worker-1@20261221T173253Z',
      ),
      '2026-12-21T17:32:53Z',
      '2026-12-21T18:39:00Z',
    );
    const card = cardOf([START_FOUR, end, stoppedClaim, TRACE_TWO, CLAIM_FOUR], 'valorkin');
    expect(card).toMatchObject({
      login: 'valorkin',
      machine: 'mac',
      status: 'STOPPED',
      startID: START_ID,
      prefix: 'hd',
      startedAt: START_AT,
      stop: {
        reason: 'cap',
        at: '2026-12-21T18:40:00Z',
        runs: 50,
        outcomes: 'handed-off:40,failed:5,completed:3,blocked:2',
      },
    });
    expect(card?.lastSign).toBeUndefined();
    expect(rowOf(card, 'hd-worker-1')).toStrictEqual({
      slot: 'hd-worker-1',
      agentID: 'valorkin/mac/hd-worker-1',
      harness: 'codex',
      model: 'gpt-6-luna',
      status: 'EXPIRED',
      issue: 384,
      title: 'feat(lint): the rule x',
      stage: 'red',
      step: 'in-red',
      head: '7bf2a9e',
      leaseUntil: '2026-12-21T19:21:48Z',
      runStartedAt: Date.parse('2026-12-21T17:32:53Z'),
      note: 'claim left at stop',
      markerURL: urlOf(140, 384),
    });
    for (const slot of ['hd-worker-2', 'hd-worker-3']) {
      expect(rowOf(card, slot)?.status).toBe('STOPPED');
    }
    expect(rowOf(card, 'hd-worker-4')).toMatchObject({
      status: 'EXPIRED',
      note: 'claim left at stop',
      leaseUntil: '2026-12-21T18:47:48Z',
      issue: 3060,
      stage: 'red-review',
      step: 'review-tests',
    });
    expect(rowOf(card, 'hd-worker-2')).toStrictEqual({
      slot: 'hd-worker-2',
      agentID: 'valorkin/mac/hd-worker-2',
      harness: 'codex',
      model: 'gpt-6-luna',
      status: 'STOPPED',
    });
  });

  it('[FBM-07] a slot with :not-started is NOT STARTED with no item, and a slot with :job is JOB with the live job that its agent id holds, or with the note "no live job" when it holds none (valid and exceptional)', () => {
    const slots = `${ONE_SLOT},hd-worker-2:codex:gpt-6-luna:not-started,hd-sweep:claude:claude-opus-5-5:job`;
    const start = comment(
      9001,
      SWEEP_LOG,
      'valorkin',
      startBody(START_AT, 'valorkin', 'mac', slots),
      START_AT,
    );
    const live = comment(
      150,
      SWEEP_LOG,
      'valorkin',
      jobLeaseBody('valorkin/mac/hd-sweep', '2026-12-21T19:13:03Z'),
      '2026-12-21T18:45:00Z',
    );
    const card = cardOf([start, live], 'valorkin');
    expect(card?.status).toBe('RUNS');
    expect(rowOf(card, 'hd-worker-2')).toStrictEqual({
      slot: 'hd-worker-2',
      agentID: 'valorkin/mac/hd-worker-2',
      harness: 'codex',
      model: 'gpt-6-luna',
      status: 'NOT STARTED',
    });
    expect(rowOf(card, 'hd-sweep')).toStrictEqual({
      slot: 'hd-sweep',
      agentID: 'valorkin/mac/hd-sweep',
      harness: 'claude',
      model: 'claude-opus-5-5',
      status: 'JOB',
      note: 'sweep',
      leaseUntil: '2026-12-21T19:13:03Z',
      runStartedAt: Date.parse('2026-12-21T18:45:00Z'),
      markerURL: urlOf(150, SWEEP_LOG),
    });
    const expired = comment(
      151,
      SWEEP_LOG,
      'valorkin',
      jobLeaseBody('valorkin/mac/hd-sweep', '2026-12-21T18:00:00Z'),
      '2026-12-21T17:30:00Z',
    );
    expect(rowOf(cardOf([start, expired], 'valorkin'), 'hd-sweep')).toStrictEqual({
      slot: 'hd-sweep',
      agentID: 'valorkin/mac/hd-sweep',
      harness: 'claude',
      model: 'claude-opus-5-5',
      status: 'JOB',
      note: 'no live job',
    });
  });

  it('[FBM-08] an old worker id with no slash gives one card for each comment author named with machine undefined and status NO START LINE, one row for each worker id with harness unknown, the model of the newest marker that has one, and no card for a marker older than 24 hours or a worker id with a slash (valid and exceptional)', () => {
    const comments: readonly BoardComment[] = [
      comment(
        200,
        300,
        'viktoriialurie',
        claimBody(
          'vl-luna-5',
          '2026-12-21T21:21:51Z',
          'answer-review-findings',
          '42a9db6dc',
          'vl-luna-5@20261221T160133Z',
        ),
        '2026-12-21T16:01:33Z',
        '2026-12-21T18:51:59Z',
      ),
      comment(
        201,
        1538,
        'viktoriialurie',
        releasedBody('vl-luna-6', 'handoff'),
        '2026-12-21T18:29:18Z',
      ),
      comment(
        202,
        1538,
        'viktoriialurie',
        'TRACE worker=vl-luna-6 model=gpt-6-luna run=vl-luna-6@20261221T201943Z outcome=handed-off off-path=2 tokens=unknown cost=unknown\nread: AGENTS.md',
        '2026-12-21T18:30:00Z',
      ),
      comment(
        203,
        1500,
        'viktoriialurie',
        'RELEASED stage=green worker=vl-luna-9 lease-until=none reason=waiting run=none',
        '2026-12-21T17:00:00Z',
      ),
      comment(
        204,
        1400,
        'viktoriialurie',
        claimBody(
          'vl-luna-old',
          '2026-12-19T11:00:00Z',
          'in-red',
          'none',
          'vl-luna-old@20261219T100000Z',
        ),
        '2026-12-19T10:00:00Z',
      ),
      comment(
        205,
        500,
        'carol',
        claimBody(
          'vl-carol-1',
          '2026-12-21T19:30:00Z',
          'in-red',
          'none',
          'vl-carol-1@20261221T180000Z',
        ),
        '2026-12-21T18:00:00Z',
      ),
      comment(
        206,
        501,
        'valorkin',
        claimBody(
          'valorkin/mac/hd-worker-9',
          '2026-12-21T19:30:00Z',
          'in-red',
          'none',
          'valorkin/mac/hd-worker-9@20261221T180000Z',
        ),
        '2026-12-21T18:00:00Z',
      ),
    ];
    const cards = cardsOf(comments);
    expect(cards).toStrictEqual([
      {
        login: 'carol',
        machine: undefined,
        status: 'NO START LINE',
        rows: [
          {
            slot: 'vl-carol-1',
            agentID: 'vl-carol-1',
            harness: 'unknown',
            model: 'gpt-6-luna',
            status: 'WORKS',
            issue: 500,
            stage: 'red',
            step: 'in-red',
            leaseUntil: '2026-12-21T19:30:00Z',
            runStartedAt: Date.parse('2026-12-21T18:00:00Z'),
            markerURL: urlOf(205, 500),
          },
        ],
      },
      {
        login: 'viktoriialurie',
        machine: undefined,
        status: 'NO START LINE',
        rows: [
          {
            slot: 'vl-luna-5',
            agentID: 'vl-luna-5',
            harness: 'unknown',
            model: 'gpt-6-luna',
            status: 'WORKS',
            issue: 300,
            title: 'docs(wire): the page',
            stage: 'red',
            step: 'answer-review-findings',
            head: '42a9db6',
            leaseUntil: '2026-12-21T21:21:51Z',
            runStartedAt: Date.parse('2026-12-21T16:01:33Z'),
            markerURL: urlOf(200, 300),
          },
          {
            slot: 'vl-luna-6',
            agentID: 'vl-luna-6',
            harness: 'unknown',
            model: 'gpt-6-luna',
            status: 'IDLE',
            issue: 1538,
            outcome: 'handed-off',
            lastAt: '2026-12-21T18:30:00Z',
            markerURL: urlOf(202, 1538),
          },
          {
            slot: 'vl-luna-9',
            agentID: 'vl-luna-9',
            harness: 'unknown',
            model: 'unknown',
            status: 'IDLE',
            issue: 1500,
            outcome: 'waiting',
            lastAt: '2026-12-21T17:00:00Z',
            markerURL: urlOf(203, 1500),
          },
        ],
      },
    ]);
  });

  it('[FBM-09] one card is shown for each login and machine pair from its newest start, an end older than 24 hours or a start older than 7 days gives no card, and the cards are ordered RUNS first, then by start time with the newest first, then the cards with no start line (valid and exceptional)', () => {
    const start = (
      id: number,
      at: string,
      login: string,
      machine: string,
      beat?: string,
    ): BoardComment =>
      comment(id, SWEEP_LOG, login, startBody(at, login, machine, ONE_SLOT, beat), at);
    const end = (
      id: number,
      at: string,
      startAt: string,
      login: string,
      machine: string,
    ): BoardComment =>
      comment(
        id,
        SWEEP_LOG,
        login,
        endBody(at, `${login}/${machine}@${startAt.replaceAll(/[-:]/gu, '')}`, login, machine),
        at,
      );
    const comments: readonly BoardComment[] = [
      start(9101, '2026-12-21T14:00:00Z', 'valorkin', 'mac'),
      start(9102, START_AT, 'valorkin', 'mac', '2026-12-21T18:50:00Z'),
      start(9103, '2026-12-21T18:30:00Z', 'bob', 'linux'),
      start(9104, '2026-12-21T17:00:00Z', 'carol', 'win'),
      start(9105, '2026-12-21T16:00:00Z', 'dave', 'mac'),
      end(9106, '2026-12-21T17:00:00Z', '2026-12-21T16:00:00Z', 'dave', 'mac'),
      start(9107, '2026-12-19T10:00:00Z', 'erin', 'mac'),
      end(9108, '2026-12-19T12:00:00Z', '2026-12-19T10:00:00Z', 'erin', 'mac'),
      start(9109, '2026-12-20T10:00:00Z', 'frank', 'mac'),
      end(9110, '2026-12-20T18:52:00Z', '2026-12-20T10:00:00Z', 'frank', 'mac'),
      start(9111, '2026-12-13T10:00:00Z', 'gina', 'mac'),
      comment(
        207,
        300,
        'viktoriialurie',
        claimBody(
          'vl-luna-5',
          '2026-12-21T21:21:51Z',
          'in-red',
          'none',
          'vl-luna-5@20261221T160133Z',
        ),
        '2026-12-21T16:01:33Z',
        '2026-12-21T18:51:59Z',
      ),
    ];
    const cards = cardsOf(comments);
    expect(cards.map((card) => [card.login, card.machine, card.status])).toStrictEqual([
      ['bob', 'linux', 'RUNS'],
      ['valorkin', 'mac', 'RUNS'],
      ['carol', 'win', 'NO STOP LINE'],
      ['dave', 'mac', 'STOPPED'],
      ['frank', 'mac', 'STOPPED'],
      ['viktoriialurie', undefined, 'NO START LINE'],
    ]);
    expect(cards.find((card) => card.login === 'valorkin')?.startID).toBe(START_ID);
  });

  it('[FBM-27] an old worker id belongs to the author of its CLAIM and TRACE lines, a RELEASED lease-expired that another author wrote for it joins the worker that it names, so the owner row is IDLE and not EXPIRED and the releasing author has no card, and a lease-expired release of a worker with no CLAIM or TRACE gives no card (valid and exceptional)', () => {
    const claim = comment(
      300,
      2220,
      'viktoriialurie',
      claimBody(
        'vl-luna-3',
        '2026-12-21T17:00:00Z',
        'in-red',
        'none',
        'vl-luna-3@20261221T160000Z',
      ),
      '2026-12-21T16:00:00Z',
      '2026-12-21T17:30:00Z',
    );
    const takeover = comment(
      301,
      2220,
      'valorkin',
      'RELEASED stage=red worker=vl-luna-3 lease-until=none reason=lease-expired',
      '2026-12-21T18:00:00Z',
    );
    const orphan = comment(
      302,
      2221,
      'valorkin',
      'RELEASED stage=red worker=vl-luna-4 lease-until=none reason=lease-expired',
      '2026-12-21T18:10:00Z',
    );
    expect(rowOf(cardOf([claim], 'viktoriialurie'), 'vl-luna-3')?.status).toBe('EXPIRED');
    const cards = cardsOf([claim, takeover, orphan]);
    expect(cards.map((card) => card.login)).toStrictEqual(['viktoriialurie']);
    expect(cards.at(0)?.rows).toStrictEqual([
      {
        slot: 'vl-luna-3',
        agentID: 'vl-luna-3',
        harness: 'unknown',
        model: 'gpt-6-luna',
        status: 'IDLE',
        issue: 2220,
        outcome: 'lease-expired',
        lastAt: '2026-12-21T18:00:00Z',
        markerURL: urlOf(301, 2220),
      },
    ]);
  });

  it('[FBM-28] an IDLE row takes its item from the newest TRACE only when that TRACE is the newest marker or has the run of the newest marker, and otherwise from the newest RELEASED with its issue and reason (valid and exceptional)', () => {
    const worker = 'vl-luna-1';
    const trace = (id: number, issue: number, run: string, at: string): BoardComment =>
      comment(
        id,
        issue,
        'valorkin',
        `TRACE worker=${worker} model=gpt-6-luna run=${run} outcome=completed off-path=0 tokens=1 cost=0\nread: `,
        at,
      );
    const released = (id: number, issue: number, run: string, at: string): BoardComment =>
      comment(
        id,
        issue,
        'valorkin',
        `RELEASED stage=red worker=${worker} lease-until=none reason=handoff run=${run}`,
        at,
      );
    const rowFor = (...comments: readonly BoardComment[]): SlotRow | undefined =>
      rowOf(cardOf(comments, 'valorkin'), worker);
    const runA = `${worker}@20261221T130000Z`;
    const runB = `${worker}@20261221T143000Z`;
    const later = rowFor(
      trace(400, 1503, runA, '2026-12-21T14:00:00Z'),
      released(401, 466, runB, '2026-12-21T14:39:26Z'),
    );
    expect(later).toMatchObject({
      issue: 466,
      outcome: 'handoff',
      lastAt: '2026-12-21T14:39:26Z',
      markerURL: urlOf(401, 466),
    });
    const same = rowFor(
      trace(402, 466, runB, '2026-12-21T14:00:00Z'),
      released(403, 466, runB, '2026-12-21T14:39:26Z'),
    );
    expect(same).toMatchObject({
      issue: 466,
      outcome: 'completed',
      lastAt: '2026-12-21T14:00:00Z',
      markerURL: urlOf(402, 466),
    });
    const newest = rowFor(
      released(404, 466, runB, '2026-12-21T14:39:26Z'),
      trace(405, 1503, runA, '2026-12-21T14:43:14Z'),
    );
    expect(newest).toMatchObject({
      issue: 1503,
      outcome: 'completed',
      lastAt: '2026-12-21T14:43:14Z',
      markerURL: urlOf(405, 1503),
    });
    const noRun = rowFor(
      trace(406, 1503, runA, '2026-12-21T14:00:00Z'),
      comment(
        407,
        466,
        'valorkin',
        `RELEASED stage=red worker=${worker} lease-until=none reason=waiting run=none`,
        '2026-12-21T14:39:26Z',
      ),
    );
    expect(noRun).toMatchObject({
      issue: 466,
      outcome: 'waiting',
      lastAt: '2026-12-21T14:39:26Z',
    });
  });

  it('[FBM-29] a start line created more than 7 days ago that is still open and updated inside the window keeps its card, and when the newest start of a runner gives no card because its end is older than 24 hours the older start that is still open gives the card (valid and exceptional)', () => {
    const long = '2026-12-12T10:00:00Z';
    const beat = '2026-12-21T18:50:00Z';
    const open = comment(
      9301,
      SWEEP_LOG,
      'valorkin',
      startBody(long, 'valorkin', 'mac', ONE_SLOT, beat),
      long,
      beat,
    );
    const live = comment(
      310,
      384,
      'valorkin',
      claimBody(
        'valorkin/mac/hd-worker-1',
        '2026-12-21T19:21:48Z',
        'in-red',
        'none',
        'valorkin/mac/hd-worker-1@20261221T173253Z',
      ),
      '2026-12-21T17:32:53Z',
      '2026-12-21T18:51:48Z',
    );
    const long1 = cardOf([open, live], 'valorkin');
    expect(long1).toMatchObject({ status: 'RUNS', startID: 'valorkin/mac@20261212T100000Z' });
    expect(rowOf(long1, 'hd-worker-1')?.status).toBe('WORKS');
    const first = '2026-12-17T09:00:00Z';
    const second = '2026-12-18T10:00:00Z';
    const ended = '2026-12-18T12:00:00Z';
    const pair = [
      comment(9302, SWEEP_LOG, 'bob', startBody(first, 'bob', 'mac', ONE_SLOT), first),
      comment(9303, SWEEP_LOG, 'bob', startBody(second, 'bob', 'mac', ONE_SLOT), second),
      comment(
        9304,
        SWEEP_LOG,
        'bob',
        endBody(ended, 'bob/mac@20261218T100000Z', 'bob', 'mac'),
        ended,
      ),
    ];
    const cards = cardsOf(pair);
    expect(cards.map((card) => [card.login, card.status, card.startID])).toStrictEqual([
      ['bob', 'NO STOP LINE', 'bob/mac@20261217T090000Z'],
    ]);
  });

  it('[FBM-32] an IDLE row carries lastAt, the creation time of the TRACE or the RELEASED that gives its item and not the update time, and a WORKS row, an EXPIRED row and a row with no run have no lastAt (valid and exceptional)', () => {
    const card = cardOf(SCENE, 'valorkin');
    expect(rowOf(card, 'hd-worker-2')?.lastAt).toBe('2026-12-21T18:24:55Z');
    expect(rowOf(card, 'hd-worker-1')).not.toHaveProperty('lastAt');
    expect(rowOf(card, 'hd-worker-4')).not.toHaveProperty('lastAt');
    expect(rowOf(card, 'hd-worker-3')).not.toHaveProperty('lastAt');
    const edited = comment(
      500,
      384,
      'valorkin',
      traceBody('valorkin/mac/hd-worker-3', 'completed'),
      '2026-12-21T17:00:00Z',
      '2026-12-21T18:10:00Z',
    );
    expect(rowOf(cardOf([...SCENE, edited], 'valorkin'), 'hd-worker-3')?.lastAt).toBe(
      '2026-12-21T17:00:00Z',
    );
    const released = comment(
      501,
      384,
      'valorkin',
      releasedBody('valorkin/mac/hd-worker-3', 'handoff'),
      '2026-12-21T17:30:00Z',
      '2026-12-21T18:20:00Z',
    );
    expect(rowOf(cardOf([...SCENE, released], 'valorkin'), 'hd-worker-3')?.lastAt).toBe(
      '2026-12-21T17:30:00Z',
    );
    const open = comment(
      502,
      384,
      'valorkin',
      claimBody(
        'valorkin/mac/hd-worker-3',
        '2026-12-21T19:21:48Z',
        'in-red',
        'none',
        'valorkin/mac/hd-worker-3@20261221T173253Z',
      ),
      '2026-12-21T17:32:53Z',
      '2026-12-21T18:51:48Z',
    );
    expect(rowOf(cardOf([...SCENE, released, open], 'valorkin'), 'hd-worker-3')).not.toHaveProperty(
      'lastAt',
    );
  });
  it('[FBM-RN1] the rows of an old worker id card are in number order, so worker 10 and worker 21 stand after worker 9 (valid, exceptional)', () => {
    const comments: readonly BoardComment[] = [10, 2, 21, 9, 1].map((number, at) =>
      comment(
        300 + at,
        400 + at,
        'viktoriialurie',
        claimBody(
          `vl-worker-${String(number)}`,
          '2026-12-21T21:21:51Z',
          'in-red',
          '42a9db6dc',
          `vl-worker-${String(number)}@20261221T160133Z`,
        ),
        '2026-12-21T16:01:33Z',
        '2026-12-21T18:51:59Z',
      ),
    );
    const card = cardOf(comments, 'viktoriialurie');
    expect(card?.rows.map((row) => row.slot)).toStrictEqual([
      'vl-worker-1',
      'vl-worker-2',
      'vl-worker-9',
      'vl-worker-10',
      'vl-worker-21',
    ]);
  });
});
