import { describe, expect, it } from '@rstest/core';
import { boardEvents, dayTotals, jobRows, markedComments } from '../src/index.ts';
import type { BoardComment, BoardEvent, DayTotals, JobRow, TotalsRow } from '../src/index.ts';
import { DAY_MS, EVENT_LIMIT } from '../src/config.ts';

const NOW = Date.parse('2026-12-21T18:52:00Z');
const SWEEP_LOG = 3050;
const MINUTE_MS = 60_000;
const START_ID = 'valorkin/mac@20261221T152551Z';
const ZERO = {
  completed: 0,
  'handed-off': 0,
  blocked: 0,
  paused: 0,
  failed: 0,
  'ownership-lost': 0,
  stopped: 0,
} as const;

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

interface TraceFields {
  readonly id: number;
  readonly author: string;
  readonly worker: string;
  readonly model: string;
  readonly outcome: string;
  readonly offPath: number;
  readonly tokens: string;
  readonly cost: string;
  readonly createdAt: string;
  readonly issue?: number;
}

function trace(fields: TraceFields): BoardComment {
  const body = `TRACE worker=${fields.worker} model=${fields.model} run=${fields.worker}@20261221T173253Z outcome=${fields.outcome} off-path=${String(fields.offPath)} tokens=${fields.tokens} cost=${fields.cost}\nread: \nself-check: clean`;
  return comment(fields.id, fields.issue ?? 3060, fields.author, body, fields.createdAt);
}

function endLine(
  id: number,
  login: string,
  machine: string,
  reason: string,
  at: string,
): BoardComment {
  const body = `CONTRIBUTE END ${at} start=${login}/${machine}@${String(id)} login=${login} machine=${machine} reason=${reason} runs=1 outcomes=none live-claims=none`;
  return comment(id, SWEEP_LOG, login, body, at);
}

function totalsOf(comments: readonly BoardComment[]): DayTotals {
  const sweep = comments.filter((item) => item.issue === SWEEP_LOG);
  return dayTotals(markedComments(comments), sweep, NOW);
}

function eventsOf(comments: readonly BoardComment[]): readonly BoardEvent[] {
  const sweep = comments.filter((item) => item.issue === SWEEP_LOG);
  return boardEvents(markedComments(comments), sweep, NOW);
}

function jobsOf(comments: readonly BoardComment[]): readonly JobRow[] {
  return jobRows(comments, NOW);
}

function lease(
  id: number,
  job: string,
  holder: string,
  leaseUntil: string,
  updatedAt: string,
  run = 'none',
): BoardComment {
  const body = `JOB LEASE job=${job} holder=${holder} model=claude-opus-5-5 vendor=anthropic lease-until=${leaseUntil} run=${run}`;
  return comment(id, SWEEP_LOG, 'valorkin', body, updatedAt, updatedAt);
}

describe('factory board totals, jobs and events: unit tests generated from this BDD description: Given TRACE, CONTRIBUTE END, JOB LEASE, CLAIM and RELEASED comments with their creation times and an input clock, When the totals of the last 24 hours, the job rows and the events are built, Then each runner has one row with the runs, the count of each outcome, the sums of off-path, tokens and cost, and a trace with unknown tokens or cost adds one to "unknown" and nothing to the sums (FBM-15); the runs for each model and the stop reasons for each runner count only the last 24 hours (FBM-16); each job shows the newest live lease as its holder, or nobody with its last lease (FBM-17); a job row carries the url of the comment of its live lease, or of its newest lease when none is live, and no url when it has no lease (FBM-33); the events list the kinds CLAIM, RELEASED, TRACE, START and END of the last 24 hours by creation time, newest first, at most 50 (FBM-18)', () => {
  it('[FBM-15] the totals give one row for each runner with the runs, the count of each outcome, the off-path sum and the token and cost sums, an old worker id is a row of its author with machine unknown, and a trace with unknown tokens or cost adds one to unknown and nothing to the token and cost sums (valid and exceptional)', () => {
    const totals = totalsOf([
      trace({
        id: 1,
        author: 'valorkin',
        worker: 'valorkin/mac/hd-worker-1',
        model: 'gpt-6-luna',
        outcome: 'failed',
        offPath: 0,
        tokens: '3352368',
        cost: '0',
        createdAt: '2026-12-21T17:00:00Z',
      }),
      trace({
        id: 2,
        author: 'valorkin',
        worker: 'valorkin/mac/hd-worker-2',
        model: 'gpt-6-luna',
        outcome: 'handed-off',
        offPath: 7,
        tokens: '8447424',
        cost: '1.25',
        createdAt: '2026-12-21T17:10:00Z',
      }),
      trace({
        id: 3,
        author: 'valorkin',
        worker: 'valorkin/mac/hd-worker-4',
        model: 'grok-4.7',
        outcome: 'completed',
        offPath: 0,
        tokens: '100',
        cost: '0.5',
        createdAt: '2026-12-21T17:20:00Z',
      }),
      trace({
        id: 4,
        author: 'valorkin',
        worker: 'valorkin/mac/hd-worker-1',
        model: 'gpt-6-luna',
        outcome: 'handed-off',
        offPath: 1,
        tokens: '500',
        cost: 'unknown',
        createdAt: '2026-12-21T17:30:00Z',
      }),
      trace({
        id: 5,
        author: 'viktoriialurie',
        worker: 'vl-luna-6',
        model: 'gpt-6-luna',
        outcome: 'handed-off',
        offPath: 2,
        tokens: 'unknown',
        cost: 'unknown',
        createdAt: '2026-12-21T17:40:00Z',
      }),
      trace({
        id: 6,
        author: 'viktoriialurie',
        worker: 'vl-luna-5',
        model: 'gpt-6-luna',
        outcome: 'stopped',
        offPath: 0,
        tokens: 'unknown',
        cost: 'unknown',
        createdAt: '2026-12-21T17:50:00Z',
      }),
    ]);
    const expected: readonly TotalsRow[] = [
      {
        login: 'valorkin',
        machine: 'mac',
        runs: 4,
        outcomes: { ...ZERO, completed: 1, 'handed-off': 2, failed: 1 },
        offPath: 8,
        tokens: 11_799_892,
        cost: 1.75,
        unknown: 1,
        models: [
          ['gpt-6-luna', 3],
          ['grok-4.7', 1],
        ],
      },
      {
        login: 'viktoriialurie',
        machine: 'unknown',
        runs: 2,
        outcomes: { ...ZERO, 'handed-off': 1, stopped: 1 },
        offPath: 2,
        tokens: 0,
        cost: 0,
        unknown: 2,
        models: [['gpt-6-luna', 2]],
      },
    ];
    expect(totals.rows).toStrictEqual(expected);
    expect(totals.byModel).toStrictEqual([
      ['gpt-6-luna', 5],
      ['grok-4.7', 1],
    ]);
  });

  it('[FBM-16] the runs for each model and the stop reasons for each runner count only the last 24 hours, a trace or an end of exactly 24 hours counts, and one older than 24 hours is left out of the rows too (valid and exceptional)', () => {
    const boundary = new Date(NOW - DAY_MS).toISOString();
    const old = new Date(NOW - DAY_MS - 3_600_000).toISOString();
    const make = (id: number, model: string, createdAt: string): BoardComment =>
      trace({
        id,
        author: 'valorkin',
        worker: 'valorkin/mac/hd-worker-1',
        model,
        outcome: 'handed-off',
        offPath: 0,
        tokens: '10',
        cost: '1',
        createdAt,
      });
    const totals = totalsOf([
      make(11, 'gpt-6-luna', '2026-12-21T17:00:00Z'),
      make(12, 'gpt-6-luna', '2026-12-21T17:10:00Z'),
      make(13, 'gpt-6-luna', boundary),
      make(14, 'grok-4.7', '2026-12-21T17:20:00Z'),
      make(15, 'gpt-6-luna', old),
      endLine(21, 'valorkin', 'mac', 'drain', '2026-12-21T10:00:00Z'),
      endLine(22, 'valorkin', 'mac', 'drain', '2026-12-21T11:00:00Z'),
      endLine(23, 'valorkin', 'mac', 'drain', '2026-12-21T12:00:00Z'),
      endLine(24, 'valorkin', 'mac', 'cap', '2026-12-21T13:00:00Z'),
      endLine(25, 'valorkin', 'mac', 'once', boundary),
      endLine(26, 'valorkin', 'mac', 'now', old),
      endLine(27, 'bob', 'linux', 'crash', '2026-12-21T14:00:00Z'),
    ]);
    expect(totals.byModel).toStrictEqual([
      ['gpt-6-luna', 3],
      ['grok-4.7', 1],
    ]);
    expect(totals.rows.map((row) => [row.login, row.machine, row.runs])).toStrictEqual([
      ['valorkin', 'mac', 4],
    ]);
    expect(totals.stops).toStrictEqual([
      { runner: 'bob/linux', reasons: [['crash', 1]] },
      {
        runner: 'valorkin/mac',
        reasons: [
          ['drain', 3],
          ['cap', 1],
          ['once', 1],
        ],
      },
    ]);
    expect(totalsOf([])).toStrictEqual({ rows: [], byModel: [], stops: [] });
  });

  it('[FBM-17] each job shows the newest live lease as its holder with model, vendor, lease and run, a job with no live lease shows no holder and the lease of its newest lease, a lease line that is not valid is ignored, and the rows keep the order sweep, watch, polish, heal, triage, main-care, pr-care, close-finished, questions, review-learning (valid, invalid and exceptional)', () => {
    const rows = jobsOf([
      lease(1, 'sweep', 'a/mac/hd-sweep', '2026-12-21T19:30:00Z', '2026-12-21T18:00:00Z'),
      lease(
        2,
        'sweep',
        'valorkin/mac/hd-sweep',
        '2026-12-21T19:13:03Z',
        '2026-12-21T18:30:00Z',
        'valorkin/mac/hd-sweep@20261221T184500Z',
      ),
      lease(3, 'sweep', 'zed/mac/hd-sweep', '2026-12-21T18:00:00Z', '2026-12-21T18:50:00Z'),
      lease(4, 'polish', 'a/mac/hd-polish', '2026-12-21T10:00:00Z', '2026-12-21T09:00:00Z'),
      lease(5, 'polish', 'b/mac/hd-polish', '2026-12-21T14:00:00Z', '2026-12-21T12:00:00Z'),
      lease(6, 'heal', 'c/mac/hd-heal', '2026-12-21T19:00:00Z', '2026-12-21T18:40:00Z'),
      lease(9, 'triage', 't/mac/hd-triage', '2026-12-21T19:05:00Z', '2026-12-21T18:45:00Z'),
      lease(7, 'Nap', 'd/mac/hd-nap', '2026-12-21T19:00:00Z', '2026-12-21T18:40:00Z'),
      comment(8, SWEEP_LOG, 'valorkin', 'a plain comment on the sweep log', '2026-12-21T18:40:00Z'),
    ]);
    expect(rows).toStrictEqual([
      {
        job: 'sweep',
        holder: 'valorkin/mac/hd-sweep',
        model: 'claude-opus-5-5',
        vendor: 'anthropic',
        leaseUntil: '2026-12-21T19:13:03Z',
        run: 'valorkin/mac/hd-sweep@20261221T184500Z',
        url: urlOf(2, SWEEP_LOG),
      },
      { job: 'watch' },
      { job: 'polish', lastLease: '2026-12-21T14:00:00Z', url: urlOf(5, SWEEP_LOG) },
      {
        job: 'heal',
        holder: 'c/mac/hd-heal',
        model: 'claude-opus-5-5',
        vendor: 'anthropic',
        leaseUntil: '2026-12-21T19:00:00Z',
        url: urlOf(6, SWEEP_LOG),
      },
      {
        job: 'triage',
        holder: 't/mac/hd-triage',
        model: 'claude-opus-5-5',
        vendor: 'anthropic',
        leaseUntil: '2026-12-21T19:05:00Z',
        url: urlOf(9, SWEEP_LOG),
      },
      { job: 'main-care' },
      { job: 'pr-care' },
      { job: 'close-finished' },
      { job: 'questions' },
      { job: 'review-learning' },
    ]);
    expect(jobsOf([]).map((row) => row.job)).toStrictEqual([
      'sweep',
      'watch',
      'polish',
      'heal',
      'triage',
      'main-care',
      'pr-care',
      'close-finished',
      'questions',
      'review-learning',
    ]);
  });

  it('[FBM-33] a job row carries the url of the comment of its live lease, else the url of the comment of its newest lease, and no url when the job has no lease, and a lease that is not valid gives no url (valid and invalid)', () => {
    const live = jobsOf([
      lease(31, 'sweep', 'a/mac/hd-sweep', '2026-12-21T19:30:00Z', '2026-12-21T18:00:00Z'),
      lease(32, 'sweep', 'b/mac/hd-sweep', '2026-12-21T19:40:00Z', '2026-12-21T18:30:00Z'),
      lease(33, 'sweep', 'c/mac/hd-sweep', '2026-12-21T18:00:00Z', '2026-12-21T18:50:00Z'),
    ]);
    expect(live.at(0)?.url).toBe(urlOf(32, SWEEP_LOG));
    const past = jobsOf([
      lease(34, 'watch', 'a/mac/hd-watch', '2026-12-21T10:00:00Z', '2026-12-21T09:00:00Z'),
      lease(35, 'watch', 'b/mac/hd-watch', '2026-12-21T12:00:00Z', '2026-12-21T11:00:00Z'),
    ]);
    expect(past.at(1)).toStrictEqual({
      job: 'watch',
      lastLease: '2026-12-21T12:00:00Z',
      url: urlOf(35, SWEEP_LOG),
    });
    const none = jobsOf([
      lease(36, 'Nap', 'd/mac/hd-nap', '2026-12-21T19:00:00Z', '2026-12-21T18:40:00Z'),
      comment(37, SWEEP_LOG, 'valorkin', 'a plain comment', '2026-12-21T18:40:00Z'),
    ]);
    for (const row of none) expect(row).toStrictEqual({ job: row.job });
  });

  it('[FBM-41] a job outside the list of the board gets a row while its lease is live and none after its end (valid, invalid)', () => {
    const live = jobsOf([
      lease(40, 'later-job', 'a/mac/hd-later-job', '2026-12-21T19:30:00Z', '2026-12-21T18:50:00Z'),
    ]);
    expect(live.at(-1)).toMatchObject({ job: 'later-job', holder: 'a/mac/hd-later-job' });
    const ended = jobsOf([
      lease(41, 'later-job', 'a/mac/hd-later-job', '2026-12-21T10:00:00Z', '2026-12-21T09:00:00Z'),
    ]);
    expect(ended).toHaveLength(10);
  });

  it('[FBM-18] the events list CLAIM at its first write only, RELEASED, TRACE, START and END of the last 24 hours with their fields, newest creation time first, and leave out an event older than 24 hours (valid and exceptional)', () => {
    const claimBody =
      'CLAIM stage=red worker=valorkin/mac/hd-worker-1 model=gpt-6-luna lease-until=2026-12-21T19:21:48Z step=in-red head=none run=valorkin/mac/hd-worker-1@20261221T173253Z';
    const start = `CONTRIBUTE START 2026-12-21T15:25:53Z start=${START_ID} login=valorkin machine=mac prefix=hd slots=a:codex:m,b:codex:m,c:codex:m,d:grok:g`;
    const events = eventsOf([
      comment(1, SWEEP_LOG, 'valorkin', start, '2026-12-21T15:25:53Z'),
      endLine(2, 'valorkin', 'mac', 'cap', '2026-12-21T18:40:00Z'),
      comment(100, 384, 'valorkin', claimBody, '2026-12-21T17:32:53Z', '2026-12-21T18:51:48Z'),
      comment(
        101,
        1538,
        'viktoriialurie',
        'RELEASED stage=red worker=vl-luna-6 lease-until=none reason=handoff run=vl-luna-6@20261221T201943Z',
        '2026-12-21T18:29:18Z',
      ),
      trace({
        id: 102,
        author: 'valorkin',
        worker: 'valorkin/mac/hd-worker-4',
        model: 'grok-4.7',
        outcome: 'handed-off',
        offPath: 0,
        tokens: '8447424',
        cost: '0',
        createdAt: '2026-12-21T18:24:55Z',
      }),
      trace({
        id: 103,
        author: 'viktoriialurie',
        worker: 'vl-luna-5',
        model: 'gpt-6-luna',
        outcome: 'handed-off',
        offPath: 2,
        tokens: 'unknown',
        cost: 'unknown',
        createdAt: '2026-12-21T18:10:00Z',
        issue: 300,
      }),
      comment(104, 400, 'valorkin', claimBody, '2026-12-20T10:00:00Z', '2026-12-21T18:00:00Z'),
      comment(105, SWEEP_LOG, 'valorkin', start, '2026-12-18T10:00:00Z'),
    ]);
    expect(events).toStrictEqual([
      {
        at: '2026-12-21T18:40:00Z',
        author: 'valorkin',
        worker: 'valorkin/mac@2',
        kind: 'CONTRIBUTE END',
        issue: SWEEP_LOG,
        fields: 'cap · runs 1',
        url: urlOf(2, SWEEP_LOG),
      },
      {
        at: '2026-12-21T18:29:18Z',
        author: 'viktoriialurie',
        worker: 'vl-luna-6',
        kind: 'RELEASED',
        issue: 1538,
        fields: 'red · handoff',
        url: urlOf(101, 1538),
      },
      {
        at: '2026-12-21T18:24:55Z',
        author: 'valorkin',
        worker: 'valorkin/mac/hd-worker-4',
        kind: 'TRACE',
        issue: 3060,
        fields: 'handed-off · off-path 0 · 8 447 424 tokens',
        url: urlOf(102, 3060),
      },
      {
        at: '2026-12-21T18:10:00Z',
        author: 'viktoriialurie',
        worker: 'vl-luna-5',
        kind: 'TRACE',
        issue: 300,
        fields: 'handed-off · off-path 2 · unknown tokens',
        url: urlOf(103, 300),
      },
      {
        at: '2026-12-21T17:32:53Z',
        author: 'valorkin',
        worker: 'valorkin/mac/hd-worker-1',
        kind: 'CLAIM',
        issue: 384,
        fields: 'red · in-red',
        url: urlOf(100, 384),
      },
      {
        at: '2026-12-21T15:25:53Z',
        author: 'valorkin',
        worker: START_ID,
        kind: 'CONTRIBUTE START',
        issue: SWEEP_LOG,
        fields: '4 slots',
        url: urlOf(1, SWEEP_LOG),
      },
    ]);
  });

  it('[FBM-24] the events keep only the newest 50 markers, newest first (valid and exceptional)', () => {
    const base = Date.parse('2026-12-21T17:00:00Z');
    const at = (index: number): string => new Date(base + index * MINUTE_MS).toISOString();
    const comments = Array.from({ length: 55 }, (_, index) =>
      trace({
        id: 1000 + index,
        author: 'valorkin',
        worker: 'valorkin/mac/hd-worker-1',
        model: 'gpt-6-luna',
        outcome: 'handed-off',
        offPath: 0,
        tokens: '1',
        cost: '0',
        createdAt: at(index),
      }),
    );
    const events = eventsOf(comments);
    expect(EVENT_LIMIT).toBe(50);
    expect(events).toHaveLength(EVENT_LIMIT);
    expect(events.at(0)?.at).toBe(at(54));
    expect(events.at(-1)?.at).toBe(at(5));
  });
});
