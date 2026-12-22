import { describe, expect, it } from '@rstest/core';
import { markedComments, runRows } from '../src/index.ts';
import type { BoardComment, RunRow } from '../src/index.ts';

const NOW = Date.parse('2026-12-22T08:00:00Z');
const HOUR_MS = 3_600_000;
const WORKER = 'valorkin/mac/hd-worker-1';
const RUN = `${WORKER}@20261222T060000Z`;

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

function claimBody(worker: string, leaseUntil: string, run: string, model = 'gpt-6-luna'): string {
  return `CLAIM stage=red worker=${worker} model=${model} lease-until=${leaseUntil} step=in-red head=none run=${run}`;
}

function releasedBody(worker: string, reason: string, run: string): string {
  return `RELEASED stage=red worker=${worker} lease-until=none reason=${reason} run=${run}`;
}

function traceBody(worker: string, run: string, tokens = '1234', cost = '0.5'): string {
  return `TRACE worker=${worker} model=grok-4.7 run=${run} outcome=handed-off off-path=2 tokens=${tokens} cost=${cost}\nread: `;
}

function rowsOf(
  comments: readonly BoardComment[],
  stops: ReadonlyMap<string, number> = new Map(),
): readonly RunRow[] {
  return runRows(markedComments(comments), NOW, stops);
}

describe('factory board runs: unit tests generated from this BDD description: Given the marked CLAIM, RELEASED and TRACE comments and an input clock, When the runs of the last 24 hours are built, Then one run holds the markers with one run id and shows the start of the id, the outcome of the TRACE, the end at the TRACE, the stage and step of the CLAIM, the model of the newest marker that has one, the facts of the TRACE and the markers in the order of time (RUN-01); a CLAIM with a live lease and no TRACE works until now (RUN-02); a CLAIM with a lease in the past is expired until the end of the lease (RUN-03); a CLAIM and a RELEASED end at the RELEASED with its reason (RUN-04); markers with no run id are one run for each worker and issue, keyed worker#issue, and start at the first marker (RUN-05); a run with no marker in 24 hours is left out and a CLAIM that was edited in 24 hours keeps its run (RUN-06); the newest start comes first and a tie is ordered by key (RUN-07); the login of a worker with slashes is its first part and an old worker id takes the author of the CLAIM, not the author of a lease-expired RELEASED (RUN-08); unknown tokens and cost stay unknown, a run id with no time falls back to the first marker, and a run with only a RELEASED has the model unknown (RUN-09); a run has all its TRACE markers oldest first and the newest is its trace (RUN-10); a CLAIM that its runner left at the stop has the result left at stop, ends at the stop and never works, with a live or a past lease, while a RELEASED or a TRACE of the run wins over it (RUN-11)', () => {
  it('[RUN-01] a CLAIM, a RELEASED and a TRACE with one run id give one row with the start of the run id, the TRACE outcome and time, the stage and step of the CLAIM, the newest model, the trace facts and three markers in the order of time (valid)', () => {
    const rows = rowsOf([
      comment(3, 384, 'valorkin', traceBody(WORKER, RUN), '2026-12-22T07:31:00Z'),
      comment(
        1,
        384,
        'valorkin',
        claimBody(WORKER, '2026-12-22T08:30:00Z', RUN),
        '2026-12-22T06:00:00Z',
        '2026-12-22T07:20:00Z',
      ),
      comment(2, 384, 'valorkin', releasedBody(WORKER, 'handoff', RUN), '2026-12-22T07:30:00Z'),
    ]);
    expect(rows).toStrictEqual([
      {
        key: RUN,
        login: 'valorkin',
        machine: 'mac',
        worker: WORKER,
        issue: 384,
        startedAt: Date.parse('2026-12-22T06:00:00Z'),
        endedAt: Date.parse('2026-12-22T07:31:00Z'),
        model: 'grok-4.7',
        stage: 'red',
        step: 'in-red',
        result: 'handed-off',
        trace: {
          at: Date.parse('2026-12-22T07:31:00Z'),
          url: urlOf(3, 384),
          outcome: 'handed-off',
          offPath: 2,
          tokens: 1234,
          cost: 0.5,
        },
        traces: [
          {
            at: Date.parse('2026-12-22T07:31:00Z'),
            url: urlOf(3, 384),
            outcome: 'handed-off',
            offPath: 2,
            tokens: 1234,
            cost: 0.5,
          },
        ],
        markers: [
          {
            at: '2026-12-22T06:00:00Z',
            author: 'valorkin',
            worker: WORKER,
            kind: 'CLAIM',
            issue: 384,
            fields: 'red · in-red',
            url: urlOf(1, 384),
          },
          {
            at: '2026-12-22T07:30:00Z',
            author: 'valorkin',
            worker: WORKER,
            kind: 'RELEASED',
            issue: 384,
            fields: 'red · handoff',
            url: urlOf(2, 384),
          },
          {
            at: '2026-12-22T07:31:00Z',
            author: 'valorkin',
            worker: WORKER,
            kind: 'TRACE',
            issue: 384,
            fields: 'handed-off · off-path 2 · 1 234 tokens',
            url: urlOf(3, 384),
          },
        ],
      },
    ]);
  });

  it('[RUN-02] a CLAIM with a live lease and no TRACE gives the result works that ends at the clock and has no trace (valid)', () => {
    const [row, ...rest] = rowsOf([
      comment(
        1,
        384,
        'valorkin',
        claimBody(WORKER, '2026-12-22T08:30:00Z', RUN),
        '2026-12-22T06:00:00Z',
        '2026-12-22T07:59:00Z',
      ),
    ]);
    expect(rest).toStrictEqual([]);
    expect(row?.result).toBe('works');
    expect(row?.endedAt).toBe(NOW);
    expect(row?.trace).toBeUndefined();
    expect(row?.model).toBe('gpt-6-luna');
  });

  it('[RUN-03] a CLAIM with a lease in the past gives the result expired that ends at the end of the lease (valid)', () => {
    const [row] = rowsOf([
      comment(
        1,
        384,
        'valorkin',
        claimBody(WORKER, '2026-12-22T07:40:00Z', RUN),
        '2026-12-22T06:00:00Z',
        '2026-12-22T07:20:00Z',
      ),
    ]);
    expect(row?.result).toBe('expired');
    expect(row?.endedAt).toBe(Date.parse('2026-12-22T07:40:00Z'));
  });

  it('[RUN-04] a CLAIM and a RELEASED give the reason as the result and end at the RELEASED, with the stage of the CLAIM (valid)', () => {
    const [row] = rowsOf([
      comment(
        1,
        384,
        'valorkin',
        claimBody(WORKER, '2026-12-22T08:30:00Z', RUN),
        '2026-12-22T06:00:00Z',
      ),
      comment(2, 384, 'valorkin', releasedBody(WORKER, 'done', RUN), '2026-12-22T07:10:00Z'),
    ]);
    expect(row?.result).toBe('done');
    expect(row?.endedAt).toBe(Date.parse('2026-12-22T07:10:00Z'));
    expect(row?.stage).toBe('red');
    expect(row?.step).toBe('in-red');
    expect(row?.trace).toBeUndefined();
  });

  it('[RUN-05] markers with no run id are one run for each worker and issue with the key worker#issue that starts at the first marker, and two workers or two issues give two runs (exceptional)', () => {
    const bare = (id: number, issue: number, at: string, body: string): BoardComment =>
      comment(id, issue, 'viktoriialurie', body, at);
    const rows = rowsOf([
      bare(1, 300, '2026-12-22T07:00:00Z', claimBody('vl-luna-5', '2026-12-22T08:30:00Z', 'none')),
      bare(2, 300, '2026-12-22T07:20:00Z', releasedBody('vl-luna-5', 'done', 'none')),
      bare(3, 300, '2026-12-22T07:05:00Z', claimBody('vl-luna-6', '2026-12-22T08:30:00Z', 'none')),
      bare(4, 301, '2026-12-22T07:10:00Z', claimBody('vl-luna-5', '2026-12-22T08:30:00Z', 'none')),
    ]);
    expect(rows.map((row) => row.key)).toStrictEqual([
      'vl-luna-5#301',
      'vl-luna-6#300',
      'vl-luna-5#300',
    ]);
    const first = rows.find((row) => row.key === 'vl-luna-5#300');
    expect(first?.startedAt).toBe(Date.parse('2026-12-22T07:00:00Z'));
    expect(first?.result).toBe('done');
    expect(first?.markers).toHaveLength(2);
  });

  it('[RUN-06] a run whose markers are all older than 24 hours is left out, and a CLAIM created 25 hours ago and edited one hour ago keeps its run (invalid and exceptional)', () => {
    const old = comment(
      1,
      384,
      'valorkin',
      claimBody(WORKER, '2026-12-21T05:00:00Z', RUN),
      '2026-12-21T06:00:00Z',
    );
    expect(rowsOf([old])).toStrictEqual([]);
    expect(rowsOf([])).toStrictEqual([]);
    const live = comment(
      2,
      384,
      'valorkin',
      claimBody(WORKER, '2026-12-22T08:30:00Z', `${WORKER}@20261221T070000Z`),
      '2026-12-21T07:00:00Z',
      new Date(NOW - HOUR_MS).toISOString(),
    );
    const rows = rowsOf([live]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.startedAt).toBe(Date.parse('2026-12-21T07:00:00Z'));
  });

  it('[RUN-07] the runs are sorted with the newest start first and a tie of the start is ordered by the key (valid)', () => {
    const run = (id: number, worker: string, stamp: string): BoardComment =>
      comment(
        id,
        400 + id,
        'valorkin',
        claimBody(worker, '2026-12-22T08:30:00Z', `${worker}@${stamp}`),
        '2026-12-22T07:00:00Z',
      );
    const rows = rowsOf([
      run(1, 'valorkin/mac/b', '20261222T050000Z'),
      run(2, 'valorkin/mac/a', '20261222T060000Z'),
      run(3, 'valorkin/mac/c', '20261222T060000Z'),
      run(4, 'valorkin/mac/d', '20261222T070000Z'),
    ]);
    expect(rows.map((row) => row.worker)).toStrictEqual([
      'valorkin/mac/d',
      'valorkin/mac/a',
      'valorkin/mac/c',
      'valorkin/mac/b',
    ]);
  });

  it('[RUN-08] the login and machine of a worker with slashes come from the worker, and an old worker id takes the author of its CLAIM and not the author of a RELEASED with the reason lease-expired (valid)', () => {
    const [slash] = rowsOf([
      comment(
        1,
        384,
        'bob',
        claimBody(
          'alice/linux/hd-worker-2',
          '2026-12-22T08:30:00Z',
          'alice/linux/hd-worker-2@20261222T060000Z',
        ),
        '2026-12-22T06:00:00Z',
      ),
    ]);
    expect(slash?.login).toBe('alice');
    expect(slash?.machine).toBe('linux');
    const [old] = rowsOf([
      comment(
        1,
        300,
        'viktoriialurie',
        claimBody('vl-luna-5', '2026-12-22T07:00:00Z', 'vl-luna-5@20261222T060000Z'),
        '2026-12-22T06:00:00Z',
      ),
      comment(
        2,
        300,
        'valorkin',
        releasedBody('vl-luna-5', 'lease-expired', 'vl-luna-5@20261222T060000Z'),
        '2026-12-22T07:30:00Z',
      ),
    ]);
    expect(old?.login).toBe('viktoriialurie');
    expect(old?.machine).toBe('unknown');
    expect(old?.result).toBe('lease-expired');
  });

  it('[RUN-09] unknown tokens and cost stay unknown, a run id with no time starts at the first marker, and a run with only a RELEASED has the model unknown and the stage of the RELEASED (exceptional)', () => {
    const [unknown] = rowsOf([
      comment(
        1,
        384,
        'valorkin',
        traceBody(WORKER, RUN, 'unknown', 'unknown'),
        '2026-12-22T07:00:00Z',
      ),
    ]);
    expect(unknown?.trace).toMatchObject({ tokens: 'unknown', cost: 'unknown' });
    const claim = claimBody(WORKER, '2026-12-22T08:30:00Z', 'custom-run');
    const [stampless] = rowsOf([comment(1, 384, 'valorkin', claim, '2026-12-22T07:05:00Z')]);
    expect(stampless).toMatchObject({
      key: 'custom-run',
      startedAt: Date.parse('2026-12-22T07:05:00Z'),
    });
    const [released] = rowsOf([
      comment(1, 384, 'valorkin', releasedBody(WORKER, 'blocked', RUN), '2026-12-22T07:05:00Z'),
    ]);
    expect(released).toMatchObject({ model: 'unknown', stage: 'red', result: 'blocked' });
    expect(released).not.toHaveProperty('step');
  });
  it('[RUN-10] two TRACE markers with one run id give one row with both traces oldest first and the newest as its trace, and a run with no TRACE has no traces (valid and exceptional)', () => {
    const [row] = rowsOf([
      comment(2, 384, 'valorkin', traceBody(WORKER, RUN, '20', '2'), '2026-12-22T07:30:00Z'),
      comment(1, 384, 'valorkin', traceBody(WORKER, RUN, '10', '1'), '2026-12-22T07:00:00Z'),
    ]);
    expect(row?.traces.map((item) => item.tokens)).toStrictEqual([10, 20]);
    expect(row?.trace?.tokens).toBe(20);
    const [claim] = rowsOf([
      comment(
        1,
        384,
        'valorkin',
        claimBody(WORKER, '2026-12-22T08:30:00Z', RUN),
        '2026-12-22T06:00:00Z',
      ),
    ]);
    expect(claim?.traces).toStrictEqual([]);
  });

  it('[RUN-11] a CLAIM left at the stop has the result left at stop and ends at the stop with a live lease and with a lease in the past, and a RELEASED or a TRACE wins over it (valid, invalid and exceptional)', () => {
    const stop = Date.parse('2026-12-22T07:00:00Z');
    const claimAt = (lease: string): BoardComment =>
      comment(1, 384, 'valorkin', claimBody(WORKER, lease, RUN), '2026-12-22T06:00:00Z');
    const stops = new Map([[urlOf(1, 384), stop]]);
    for (const lease of ['2026-12-22T08:30:00Z', '2026-12-22T06:30:00Z']) {
      const [row] = rowsOf([claimAt(lease)], stops);
      expect(row?.result, lease).toBe('left at stop');
      expect(row?.endedAt, lease).toBe(stop);
    }
    expect(rowsOf([claimAt('2026-12-22T08:30:00Z')]).at(0)?.result).toBe('works');
    const other = new Map([[urlOf(9, 9), stop]]);
    expect(rowsOf([claimAt('2026-12-22T08:30:00Z')], other).at(0)?.result).toBe('works');
    const released = comment(
      2,
      384,
      'valorkin',
      releasedBody(WORKER, 'handoff', RUN),
      '2026-12-22T06:30:00Z',
    );
    expect(rowsOf([claimAt('2026-12-22T08:30:00Z'), released], stops).at(0)?.result).toBe(
      'handoff',
    );
    const trace = comment(3, 384, 'valorkin', traceBody(WORKER, RUN), '2026-12-22T06:40:00Z');
    expect(rowsOf([claimAt('2026-12-22T08:30:00Z'), trace], stops).at(0)?.result).toBe(
      'handed-off',
    );
  });
});
