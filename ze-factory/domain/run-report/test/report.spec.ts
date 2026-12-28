import { describe, expect, it } from '@rstest/core';
import { parseEvents } from '../src/events.ts';
import type { FolderFacts } from '../src/folder.ts';
import { buildReport } from '../src/report.ts';
import { renderReport, renderShort } from '../src/render.ts';
import { endLine, lineOf } from './support/events.ts';

const RUN_A = 'o/m/w1@20261220T090000Z';
const RUN_B = 'o/m/w2@20261220T091000Z';
const RUN_C = 'o/m/w1@20261220T100000Z';
const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 20, 9, 0, 0);

function folder(patch: Partial<FolderFacts>): FolderFacts {
  return {
    orderAt: undefined,
    firstResultAt: undefined,
    acceptedAt: undefined,
    endedAt: undefined,
    state: undefined,
    model: undefined,
    issue: undefined,
    causes: [],
    unreadable: 0,
    ...patch,
  };
}

const TEXT = [
  endLine({
    run: RUN_A,
    at: '2026-12-20T09:40:00.000Z',
    extra: { state: 'red', harness: 'grok', model: 'grok-4.7', tokens: 1000 },
  }),
  endLine({
    run: RUN_B,
    at: '2026-12-20T09:50:00.000Z',
    outcome: 'failed',
    cause: 'x'.repeat(80),
    extra: { state: 'red', harness: 'grok', model: 'grok-4.7', tokens: 3000 },
  }),
  endLine({
    run: RUN_C,
    at: '2026-12-20T10:30:00.000Z',
    outcome: 'blocked',
    cause: 'needs a model decision',
  }),
  lineOf({
    at: '2026-12-20T09:01:00.000Z',
    event: 'heavy-queued',
    slot: 'w1',
    detail: { kind: 'prepare' },
  }),
  lineOf({
    at: '2026-12-20T09:01:05.000Z',
    event: 'heavy-ended',
    slot: 'w1',
    detail: { waitMs: 5000, runMs: 1 },
  }),
  lineOf({
    at: '2026-12-20T09:02:00.000Z',
    event: 'heavy-queued',
    slot: 'w2',
    detail: { kind: 'gate' },
  }),
  lineOf({
    at: '2026-12-20T09:02:30.000Z',
    event: 'heavy-ended',
    slot: 'w2',
    detail: { waitMs: 30000 },
  }),
  lineOf({
    at: '2026-12-20T09:03:00.000Z',
    event: 'heavy-ended',
    slot: 'w3',
    detail: { waitMs: 1000 },
  }),
  lineOf({
    at: '2026-12-20T09:04:00.000Z',
    event: 'line-skipped',
    detail: { why: 'cooldown until 2026-12-21T02:37:51.785Z' },
  }),
  lineOf({
    at: '2026-12-20T09:05:00.000Z',
    event: 'line-skipped',
    detail: { why: 'cooldown until 2026-12-21T03:00:00.000Z' },
  }),
  lineOf({ at: '2026-12-20T09:06:00.000Z', event: 'line-skipped', detail: { why: 'stage moved' } }),
  lineOf({ at: '2026-12-19T09:06:00.000Z', event: 'line-skipped', detail: { why: 'too old' } }),
].join('\n');

const FOLDERS = new Map<string, FolderFacts>([
  [
    RUN_A,
    folder({
      state: 'red',
      orderAt: T0 + 2 * MIN,
      firstResultAt: T0 + 12 * MIN,
      acceptedAt: T0 + 22 * MIN,
      endedAt: T0 + 40 * MIN,
      causes: ['You asked for: issue 5. The agent-director did it:'],
    }),
  ],
  [
    RUN_B,
    folder({
      state: 'red',
      orderAt: T0 + 14 * MIN,
      firstResultAt: T0 + 34 * MIN,
      causes: [
        'The gate `The gate preflight failed: x` failed after your result',
        'The gate `The gate preflight failed: y` failed after your result',
      ],
      unreadable: 1,
    }),
  ],
]);

function report() {
  const parsed = parseEvents(TEXT);
  return buildReport({
    events: parsed.events,
    folders: FOLDERS,
    unreadable: parsed.unreadable,
    from: Date.UTC(2026, 11, 20, 0, 0, 0),
    to: Date.UTC(2026, 11, 21, 0, 0, 0),
  });
}

describe('run report: unit tests generated from this BDD description: Given the events of a day and the facts of the run folders of the runs that ended, When the report is built, Then orders are counted by state and outcome, the causes of failed and blocked orders are counted by their first 60 characters, the time of each phase has the median and the maximum in minutes per state, extra rounds are counted by group and normalized cause, tokens are summed per state and per harness and model with the three most expensive orders, the heavy queue is told by kind with the median, the 90th percentile and the maximum of the wait in seconds, skips are counted by reason with every cooldown folded into one, events before the window are left out, and a run with no folder facts still counts as an order', () => {
  it('[ADRR-20] orders are counted by state and outcome, and a run with no state is unknown (valid)', () => {
    const built = report();
    expect(built.orders).toStrictEqual([
      {
        state: 'red',
        counts: {
          'handed-off': 1,
          'no-turn': 0,
          completed: 0,
          failed: 1,
          blocked: 0,
          stopped: 0,
          other: 0,
        },
        total: 2,
      },
      {
        state: 'unknown',
        counts: {
          'handed-off': 0,
          'no-turn': 0,
          completed: 0,
          failed: 0,
          blocked: 1,
          stopped: 0,
          other: 0,
        },
        total: 1,
      },
    ]);
  });

  it('[ADRR-21] the causes of failed and blocked orders are counted and cut to 60 characters (valid)', () => {
    expect(report().causes).toStrictEqual([
      { outcome: 'blocked', cause: 'needs a model decision', count: 1 },
      { outcome: 'failed', cause: 'x'.repeat(60), count: 1 },
    ]);
  });

  it('[ADRR-22] the phases of a state have the median and the maximum in minutes, and a phase that no run has is empty (valid)', () => {
    const red = report().times.find((row) => row.state === 'red');
    expect(red?.phases[0]).toStrictEqual({ runs: 2, median: 3, max: 4 });
    expect(red?.phases[1]).toStrictEqual({ runs: 2, median: 15, max: 20 });
    expect(red?.phases[2]).toStrictEqual({ runs: 1, median: 10, max: 10 });
    expect(red?.phases[3]).toStrictEqual({ runs: 1, median: 18, max: 18 });
    const unknown = report().times.find((row) => row.state === 'unknown');
    expect(unknown?.phases).toStrictEqual([undefined, undefined, undefined, undefined]);
  });

  it('[ADRR-23] extra rounds are counted by group and by normalized cause, a failed gate by its name (valid)', () => {
    expect(report().rounds).toStrictEqual([
      { group: 'gate failed', key: 'preflight', count: 2 },
      {
        group: 'input request',
        key: 'You asked for: issue N. The agent-director did it:',
        count: 1,
      },
    ]);
  });

  it('[ADRR-24] tokens are summed per state and per harness and model, with the most expensive orders first, and orders with no count are left out (valid)', () => {
    const { tokens } = report();
    expect(tokens.known).toBe(2);
    expect(tokens.runs).toBe(3);
    expect(tokens.byState).toStrictEqual([{ label: 'red', runs: 2, sum: 4000, median: 2000 }]);
    expect(tokens.byModel).toStrictEqual([
      { label: 'grok grok-4.7', runs: 2, sum: 4000, median: 2000 },
    ]);
    expect(tokens.top).toStrictEqual([
      { runID: RUN_B, state: 'red', tokens: 3000 },
      { runID: RUN_A, state: 'red', tokens: 1000 },
    ]);
  });

  it('[ADRR-25] the heavy queue pairs each end with the queued kind of its slot and says unknown for an end with no queue event (valid)', () => {
    expect(report().heavy).toStrictEqual([
      { kind: 'gate', jobs: 1, median: 30, p90: 30, max: 30 },
      { kind: 'prepare', jobs: 1, median: 5, p90: 5, max: 5 },
      { kind: 'unknown', jobs: 1, median: 1, p90: 1, max: 1 },
    ]);
  });

  it('[ADRR-26] skips are counted by reason with the cooldown reasons folded and the events before the window left out (valid)', () => {
    expect(report().skips).toStrictEqual([
      { why: 'cooldown', count: 2 },
      { why: 'stage moved', count: 1 },
    ]);
  });

  it('[ADRR-27] the unreadable count adds the broken lines and the unreadable files of the runs in the window (invalid)', () => {
    expect(report().unreadable).toBe(1);
    const parsed = parseEvents(`${TEXT}\nnot json`);
    const again = buildReport({
      events: parsed.events,
      folders: FOLDERS,
      unreadable: parsed.unreadable,
      from: 0,
      to: 1,
    });
    expect(again.unreadable).toBe(2);
  });

  it('[ADRR-28] an empty log gives an empty report that still renders with unreadable 0 (exceptional)', () => {
    const empty = buildReport({
      events: [],
      folders: new Map(),
      unreadable: 0,
      from: 0,
      to: 3_600_000,
    });
    expect(empty.ends).toStrictEqual([]);
    const lines = renderReport(empty);
    expect(lines.at(-1)).toBe('unreadable: 0');
    expect(lines).toContain(
      'Report of the agent-director: 1970-01-01T00:00:00.000Z to 1970-01-01T01:00:00.000Z (1 h)',
    );
    expect(lines.filter((line) => line === 'none')).toHaveLength(6);
  });

  it('[ADRR-29] the full text has the tables and the short text has the orders and the tokens only (valid)', () => {
    const full = renderReport(report()).join('\n');
    expect(full).toContain(
      'state    handed-off  no-turn  completed  failed  blocked  stopped  other  orders',
    );
    expect(full).toContain(
      'red               1        0          0       1        0        0      0       2',
    );
    expect(full).toContain(
      '1  failed: xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
    );
    expect(full).toContain('gate failed: 2');
    expect(full).toContain('  2  preflight');
    expect(full).toContain('tokens known for 2 of 3 orders');
    expect(full).toContain('2  cooldown');
    const short = renderShort(report()).join('\n');
    expect(short).toContain('Report of this run: 3 orders');
    expect(short).toContain('tokens known for 2 of 3 orders');
    expect(short).not.toContain('Heavy queue');
    expect(short).toContain('unreadable: 1');
  });

  it('[ADRR-28] a heavy-ended event with a kind is counted by that kind, whatever was queued before it, and it takes its place in the queue of the slot (valid, exceptional)', () => {
    const text = [
      lineOf({
        at: '2026-12-20T09:01:00.000Z',
        event: 'heavy-queued',
        slot: 'w9',
        detail: { kind: 'prepare' },
      }),
      lineOf({
        at: '2026-12-20T09:01:01.000Z',
        event: 'heavy-queued',
        slot: 'w9',
        detail: { kind: 'prepare' },
      }),
      lineOf({
        at: '2026-12-20T09:01:20.000Z',
        event: 'heavy-ended',
        slot: 'w9',
        detail: { waitMs: 20000, kind: 'gate' },
      }),
      lineOf({
        at: '2026-12-20T09:02:00.000Z',
        event: 'heavy-ended',
        slot: 'w9',
        detail: { waitMs: 60000 },
      }),
      lineOf({
        at: '2026-12-20T09:03:00.000Z',
        event: 'heavy-ended',
        slot: 'w9',
        detail: { waitMs: 70000 },
      }),
    ].join('\n');
    const parsed = parseEvents(text);
    const built = buildReport({
      events: parsed.events,
      folders: new Map(),
      unreadable: 0,
      from: Date.UTC(2026, 11, 20, 0, 0, 0),
      to: Date.UTC(2026, 11, 21, 0, 0, 0),
    });
    expect(built.heavy).toStrictEqual([
      { kind: 'gate', jobs: 1, median: 20, p90: 20, max: 20 },
      { kind: 'prepare', jobs: 1, median: 60, p90: 60, max: 60 },
      { kind: 'unknown', jobs: 1, median: 70, p90: 70, max: 70 },
    ]);
  });
});
