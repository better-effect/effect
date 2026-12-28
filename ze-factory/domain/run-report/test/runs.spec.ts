import { describe, expect, it } from '@rstest/core';
import { parseEvents } from '../src/events.ts';
import { buildReport } from '../src/report.ts';
import { renderReport } from '../src/render.ts';
import { runEndsOf } from '../src/runs.ts';
import { endLine, lineOf } from './support/events.ts';

const RUN = 'o/m/w1@20261220T090000Z';
const OTHER = 'o/m/w2@20261220T091000Z';
const FROM = Date.UTC(2026, 11, 20, 8, 0, 0);
const TO = Date.UTC(2026, 11, 20, 12, 0, 0);

function reportOf(lines: readonly string[]) {
  return buildReport({
    events: parseEvents(lines.join('\n')).events,
    folders: new Map(),
    unreadable: 0,
    from: FROM,
    to: TO,
  });
}

function fill(run: string, at: string, tokens: number | null): string {
  return lineOf({
    at,
    event: 'trace-usage-filled',
    slot: 'w1',
    runId: run,
    detail: { runId: run, tokens, cost: null },
  });
}

describe('run report runs: unit tests generated from this BDD description: Given an event log with run-ended events, trace-usage-filled events and trace-unposted events, When the report reads the runs, Then a run counts once with its newest end (RTK-01), a run-ended event with no run id is unreadable (RTK-02), the tokens of a run come from the late usage fill when it holds a number (RTK-03, RTK-04, RTK-05), and the runs whose TRACE was not posted are counted once each in their own line, less the runs that a later finish posted (RTK-06, RTK-07), and a run that ended with no turn has its own column and is no hand-off (RTK-08)', () => {
  it('[RTK-01] two run-ended events of one run give one row, the newest (valid)', () => {
    const events = parseEvents(
      [
        endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z', outcome: 'failed', cause: 'first' }),
        endLine({ run: RUN, at: '2026-12-20T09:41:00.000Z', outcome: 'handed-off' }),
      ].join('\n'),
    ).events;
    const ends = runEndsOf(events);
    expect(ends).toHaveLength(1);
    expect(ends[0]).toMatchObject({ runID: RUN, outcome: 'handed-off' });
    expect(reportOf([endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z' })]).ends).toHaveLength(1);
  });

  it('[RTK-08] a run that ended with no turn counts in its own column, not as a hand-off and not as other (valid)', () => {
    const report = reportOf([
      endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z', outcome: 'no-turn' }),
      endLine({ run: OTHER, at: '2026-12-20T09:41:00.000Z', outcome: 'handed-off' }),
    ]);
    const counts = report.orders.map((row) => row.counts);
    expect(counts).toMatchObject([{ 'handed-off': 1, 'no-turn': 1, other: 0 }]);
    expect(renderReport(report).join('\n')).toContain('no-turn');
  });

  it('[RTK-02] a run-ended event with no run id adds one to unreadable (invalid)', () => {
    const noRun = lineOf({
      at: '2026-12-20T09:42:00.000Z',
      event: 'run-ended',
      slot: 'w1',
      detail: { outcome: 'failed' },
    });
    const report = reportOf([endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z' }), noRun]);
    expect(report.ends).toHaveLength(1);
    expect(report.unreadable).toBe(1);
  });

  it('[RTK-03] a trace-usage-filled event with 1200 tokens after a run-ended with null gives 1200 (valid)', () => {
    const report = reportOf([
      endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z', extra: { tokens: null } }),
      fill(RUN, '2026-12-20T09:50:00.000Z', 1200),
    ]);
    expect(report.ends[0]?.tokens).toBe(1200);
  });

  it('[RTK-04] a fill event of another run changes nothing (invalid)', () => {
    const report = reportOf([
      endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z', extra: { tokens: 50 } }),
      fill(OTHER, '2026-12-20T09:50:00.000Z', 1200),
    ]);
    expect(report.ends[0]?.tokens).toBe(50);
  });

  it('[RTK-05] a fill event with null tokens keeps the run-ended value (exceptional)', () => {
    const report = reportOf([
      endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z', extra: { tokens: 50 } }),
      fill(RUN, '2026-12-20T09:50:00.000Z', null),
    ]);
    expect(report.ends[0]?.tokens).toBe(50);
  });

  it('[RTK-06] two trace-unposted events give the report line traces not posted: 2 (exceptional)', () => {
    const unposted = (at: string, run: string): string =>
      lineOf({ at, event: 'trace-unposted', slot: 'w1', runId: run, detail: { runId: run } });
    const report = reportOf([
      endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z' }),
      unposted('2026-12-20T09:41:00.000Z', RUN),
      unposted('2026-12-20T09:42:00.000Z', OTHER),
    ]);
    expect(report.unposted).toBe(2);
    expect(renderReport(report)).toContain('traces not posted: 2');
    expect(renderReport(reportOf([]))).not.toContain('traces not posted');
  });

  it('[RTK-07] a run that was refused twice counts once, and a run whose later finish posted the TRACE does not count (valid)', () => {
    const unposted = (at: string, run: string): string =>
      lineOf({ at, event: 'trace-unposted', slot: 'w1', runId: run, detail: { runId: run } });
    const posted = (at: string, run: string): string =>
      lineOf({ at, event: 'trace-posted', slot: 'w1', runId: run, detail: { runId: run } });
    const twice = reportOf([
      unposted('2026-12-20T09:41:00.000Z', RUN),
      unposted('2026-12-20T09:42:00.000Z', RUN),
    ]);
    expect(twice.unposted).toBe(1);
    const later = reportOf([
      unposted('2026-12-20T09:41:00.000Z', RUN),
      unposted('2026-12-20T09:42:00.000Z', OTHER),
      posted('2026-12-20T09:43:00.000Z', RUN),
    ]);
    expect(later.unposted).toBe(1);
    const again = reportOf([
      posted('2026-12-20T09:40:00.000Z', RUN),
      unposted('2026-12-20T09:41:00.000Z', RUN),
    ]);
    expect(again.unposted).toBe(1);
  });
});
