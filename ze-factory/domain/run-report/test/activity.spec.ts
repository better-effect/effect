import { describe, expect, it } from '@rstest/core';
import { DEFAULT_LIMITS, shortCause } from '../src/activity.ts';
import { EMPTY_WINDOW, renderActivity } from '../src/activity-render.ts';
import { sumOf } from '../src/stats.ts';
import type { EventSeed } from './support/events.ts';
import { RUN, activityOf, at, ended, oldJob, opTimes, timeOf } from './support/activity.ts';

const MIN = 60_000;

const OLD_RUN: readonly EventSeed[] = Object.freeze([
  opTimes('10:05:00', 4 * MIN, { order: 3 * MIN, send: 30_000 }),
  ...oldJob({
    queued: '10:10:00',
    end: '10:16:00',
    waitMs: 2 * MIN,
    runMs: 4 * MIN,
    label: 'gate-1-lint-types.log',
  }),
  opTimes('10:17:00', 9 * MIN, {
    'finish:gates': 7 * MIN,
    answer: 30_000,
    send: 10_000,
    finish: 8 * MIN,
  }),
  ...oldJob({
    queued: '10:21:00',
    end: '10:22:00',
    waitMs: 0,
    runMs: MIN,
    label: 'gate-2-lint-types.log',
  }),
  opTimes('10:25:00', 5 * MIN, {
    'finish:gates': 2 * MIN,
    'finish:effects': MIN,
    'close:session': 5000,
    'close:trace': 30_000,
  }),
  ended('10:25:00'),
]);

const NEW_RUN = 'o/m/w2@20261224T100000Z';

function newEvent(
  clock: string,
  event: string,
  detail: Readonly<Record<string, unknown>>,
): EventSeed {
  return { at: at(clock), event, slot: 'w2', runId: NEW_RUN, detail };
}

function pick(clock: string, slot: string, skips: Readonly<Record<string, number>>): EventSeed {
  return { at: at(clock), event: 'pick-empty', slot, detail: { lines: 9, skips } };
}

function unstaffed(clock: string, detail: Readonly<Record<string, unknown>>): EventSeed {
  return { at: at(clock), event: 'decide-unstaffed', detail };
}

function beat(clock: string, slots: number): EventSeed {
  return { at: at(clock), event: 'start-beat', detail: { comment: 1, slots } };
}

describe('activity of the runs: unit tests generated from this BDD description: Given the events of a runner, of the old format with no run id on the heavy events or of the new format with a job id, When the activity is built, Then the parts of a run add up to its total, the time the model answers is the time between two operations, a queue wait and a check go before the operation around them, the cause of a stop is what stopped the runner, and a run with no end is running or has no end', () => {
  it('[ACT-01] an old run is joined by slot and time, and its parts add up to its total (valid)', () => {
    const [run] = activityOf(OLD_RUN).runs;
    expect(run).toMatchObject({ issue: 7, state: 'green', model: 'm-1', totalMs: 25 * MIN });
    expect(run?.split).toStrictEqual({
      prepare: 5 * MIN,
      model: 6 * MIN,
      requests: 30_000,
      queue: 2 * MIN,
      checks: 5 * MIN,
      effects: 90_000,
      other: 5 * MIN,
    });
    expect(sumOf(Object.values(run?.split ?? {}))).toBe(run?.totalMs);
    expect([run?.rounds, run?.gateRounds]).toStrictEqual([2, 2]);
  });

  it('[ACT-02] two jobs of a new run at the same time are paired by the job id, and the parts still add up (valid)', () => {
    const job = (id: string): Readonly<Record<string, unknown>> => ({
      job: id,
      label: `${id}.log`,
      group: 'long',
      kind: 'gate',
    });
    const activity = activityOf([
      newEvent('10:01:00', 'heavy-queued', { ...job('a'), issue: 8, ahead: 0 }),
      newEvent('10:01:00', 'heavy-queued', { ...job('b'), issue: 8, ahead: 1 }),
      newEvent('10:03:00', 'heavy-started', { ...job('b'), waitMs: 2 * MIN, lane: 1 }),
      newEvent('10:04:00', 'heavy-started', { ...job('a'), waitMs: 3 * MIN, lane: 0 }),
      newEvent('10:05:00', 'heavy-ended', {
        ...job('b'),
        waitMs: 2 * MIN,
        runMs: 2 * MIN,
        result: 'ok',
      }),
      newEvent('10:06:00', 'heavy-ended', {
        ...job('a'),
        waitMs: 3 * MIN,
        runMs: 2 * MIN,
        result: 'ok',
      }),
      ended('10:10:00', { issue: 8 }, NEW_RUN),
    ]);
    const [run] = activity.runs;
    expect([run?.split.queue, run?.split.checks]).toStrictEqual([2 * MIN, 3 * MIN]);
    expect(sumOf(Object.values(run?.split ?? {}))).toBe(10 * MIN);
    expect(activity.director.lanes).toStrictEqual([
      { lane: 'long 0', jobs: 1, waitMs: 3 * MIN, longestMs: 3 * MIN },
      { lane: 'long 1', jobs: 1, waitMs: 2 * MIN, longestMs: 2 * MIN },
    ]);
  });

  it('[ACT-03] a run that the drain timeout stopped names the drain, and a long cause keeps its head and its tail (valid)', () => {
    const stopped = ended('10:25:00', { outcome: 'stopped', cause: 'stopped-by-a-person' });
    const [run] = activityOf([
      { at: at('10:01:00'), event: 'self-update-drain', detail: { paths: ['x'] } },
      { at: at('10:24:00'), event: 'self-update-drain-timeout', detail: { minutes: 30, runs: 1 } },
      stopped,
    ]).runs;
    expect(run?.cause).toBe('the runner: the self-update drain passed 30 min');
    const [person] = activityOf([stopped]).runs;
    expect(person?.cause).toBe('stopped-by-a-person');
    expect(shortCause(`git failed ${'x'.repeat(300)} timed out`)).toMatch(
      /^git failed .* timed out$/u,
    );
    expect(shortCause('short')).toBe('short');
  });

  it('[ACT-04] a run with no end is running, and a run with no end whose slot took another run has no end (exceptional)', () => {
    const later = 'o/m/w1@20261224T103000Z';
    const claim = (clock: string, runId: string): EventSeed => ({
      at: at(clock),
      event: 'claim-beaten',
      slot: 'w1',
      runId,
    });
    const { runs } = activityOf([claim('10:10:00', RUN), claim('10:50:00', later)]);
    expect(runs.map((run) => [run.runID, run.outcome, run.totalMs])).toStrictEqual([
      [RUN, 'no end', 10 * MIN],
      [later, 'running', 30 * MIN],
    ]);
  });
});

describe('activity of the director: unit tests generated from this BDD description: Given start, stop, drain, pick and call events, When the activity is built, Then each idle slot minute has one reason, a drain has its length, the calls are added, the four health numbers are shares and medians, and each anomaly is told', () => {
  it('[ACT-10] the idle slot minutes are shared out over the drain, the restart, the empty pick and no reason, and they fill the slot time (valid)', () => {
    const { director } = activityOf(
      [
        beat('10:00:00', 2),
        ended('10:20:00'),
        pick('10:20:00', 'w1', { 'flow-limit': 8, 'live-claim': 1 }),
        { at: at('10:30:00'), event: 'self-update-drain', detail: { paths: [] } },
        {
          at: at('10:50:00'),
          event: 'stop-ended',
          detail: { kind: 'now', reason: 'self-update', exit: 75, ms: 1, live: 0 },
        },
        { at: at('10:50:10'), event: 'supervisor-restart', detail: {} },
        { at: at('10:55:00'), event: 'tails-recovered', detail: { count: 0 } },
        { at: at('10:58:00'), event: 'gh-calls', detail: { calls: 5, total: 9, kinds: { a: 5 } } },
      ],
      '10:00:00',
      '11:00:00',
    );
    const idle = new Map(director.idle.map((row) => [row.reason, row.ms / MIN]));
    expect(idle).toStrictEqual(
      new Map([
        ['drain', 40],
        ['no reason in the log', 35],
        ['pick empty: flow-limit', 15],
        ['restart', 10],
      ]),
    );
    expect(director.busyMs + sumOf(director.idle.map((row) => row.ms))).toBe(director.slotMs);
    expect(director.drains).toStrictEqual([
      {
        from: timeOf('10:30:00'),
        to: timeOf('10:50:00'),
        reason: 'self-update',
        open: false,
        timedOut: false,
      },
    ]);
    expect(director.starts).toHaveLength(1);
    expect(director.stops).toStrictEqual([
      { at: timeOf('10:50:00'), reason: 'self-update', exit: 75 },
    ]);
    expect(director.gh).toStrictEqual({ calls: 5, kinds: [['a', 5]], remaining: undefined });
  });

  it('[ACT-11] the health numbers are the model share of the slots and of the runs, the median wait and the median hand-off (valid)', () => {
    const { health } = activityOf([beat('10:00:00', 1), ...OLD_RUN]);
    expect(health).toStrictEqual({
      slotUse: 0.1,
      modelShare: 6 / 25,
      medianQueueMs: 2 * MIN,
      claimToHandOffMs: 25 * MIN,
    });
  });

  it('[ACT-12] a long run, a repeated failure, a gate that ran twice on one tree and a slot that stays free are told (valid)', () => {
    const failed = (clock: string, why: string): EventSeed =>
      newEvent(clock, 'generate-failed', { command: 'pnpm gen', why });
    const gate = (clock: string, head: string, ms: number): EventSeed =>
      newEvent(clock, 'gate-ran', {
        gate: 'vocabulary',
        head,
        round: 1,
        result: 'ok',
        ms,
        issue: 7,
      });
    const activity = activityOf(
      [
        failed('10:01:00', 'build [local cache] broke at 12'),
        failed('10:09:00', 'build broke at 13'),
        gate('10:10:00', 'abcdef123', 60_000),
        gate('10:20:00', 'abcdef123', 60_000),
        gate('10:30:00', 'fedcba321', 60_000),
        gate('10:31:00', 'fedcba321', DEFAULT_LIMITS.gateMs - 1),
        ended('11:10:00', {}, NEW_RUN),
        pick('11:11:00', 'w3', { 'flow-limit': 9 }),
      ],
      '10:00:00',
      '11:30:00',
    );
    expect(activity.anomalies.map((each) => [each.kind, each.text])).toStrictEqual([
      ['long-run', '#7 green (w2) took 70 min, the limit is 60'],
      ['same-failure', '#7 green (w2): `pnpm gen` failed 2 times with the same failure'],
      ['gate-twice', '#7 green (w2): gate vocabulary ran 2 times on the tree abcdef1'],
      [
        'free-slot',
        '1 slots were free over 10 min while up to 9 items were listed: no reason in the log',
      ],
      [
        'free-slot',
        '1 slots were free over 10 min while up to 9 items were listed: pick empty: flow-limit',
      ],
    ]);
  });

  it('[ACT-14] the last word on the open decisions with no slot is an anomaly with its issues and the reason of each vendor (valid)', () => {
    const vendors = { claude: { 'asker vendor': 2 }, gpt: { 'no slot lists decide': 2 } };
    const activity = activityOf([
      unstaffed('10:01:00', { open: 9, unstaffed: 9 }),
      unstaffed('10:31:00', { open: 3, unstaffed: 2, issues: [7, 9], vendors }),
    ]);
    expect(activity.anomalies).toStrictEqual([
      {
        kind: 'decide-unstaffed',
        text: '2 of 3 open decision issues have no slot that may pick (#7, #9); claude: asker vendor 2; gpt: no slot lists decide 2',
      },
    ]);
  });

  it('[ACT-15] a gap that is closed again is no anomaly, and a detail with wrong types gives what it holds (invalid, exceptional)', () => {
    const first = unstaffed('10:01:00', { open: 1, unstaffed: 1 });
    const closed = unstaffed('10:31:00', { open: 1, unstaffed: 0, issues: [], vendors: {} });
    expect(activityOf([first, closed]).anomalies).toStrictEqual([]);
    const broken = unstaffed('10:31:00', { unstaffed: 1, issues: 'x', vendors: { gpt: 1 } });
    expect(activityOf([broken]).anomalies.map((each) => each.text)).toStrictEqual([
      '1 of 1 open decision issues have no slot that may pick; gpt: no reason in the log',
    ]);
  });

  it('[ACT-13] an old run whose gate ran in two rounds says that the log does not name the tree (valid)', () => {
    const twice = activityOf(OLD_RUN).anomalies.filter((each) => each.kind === 'gate-twice');
    expect(twice).toHaveLength(1);
    expect(twice[0]?.text).toContain('does not name the tree: lint-types 2x 5 min');
  });
});

describe('activity text: unit tests generated from this BDD description: Given an activity, When it is printed, Then the runs, the director, the health and the anomalies have a part each, a broken line is skipped and counted, and an empty window is one clear line', () => {
  it('[ACT-20] the text has the five parts and the sums (valid)', () => {
    const lines = renderActivity(activityOf(OLD_RUN));
    for (const part of ['Runs, in minutes', 'Director', 'Why idle', 'Health', 'Anomalies']) {
      expect(lines).toContain(part);
    }
    const [row] = lines.filter((line) => line.startsWith('#7'));
    expect(row?.split(/\s{2,}/u)).toStrictEqual([
      '#7',
      'green',
      'm-1',
      'handed-off',
      '25.0',
      '5.0',
      '6.0',
      '0.5',
      '2.0',
      '5.0',
      '1.5',
      '5.0',
      '2',
      '2',
    ]);
  });

  it('[ACT-21] a broken line is skipped and counted, and the run around it stays (invalid)', () => {
    const activity = activityOf(OLD_RUN, '10:00:00', '11:00:00', ['{"at":', '[1]']);
    expect(activity.runs).toHaveLength(1);
    expect(renderActivity(activity).at(-1)).toBe('broken lines skipped: 2');
  });

  it('[ACT-22] an empty log and a window with no event print the clear line, and no share is a number (exceptional)', () => {
    for (const seeds of [[], [ended('09:00:00', {}, 'o/m/w1@20261224T080000Z')]]) {
      const activity = activityOf(seeds);
      expect(renderActivity(activity)).toStrictEqual([
        'Activity of the agent-director: 2026-12-24T10:00:00Z to 2026-12-24T11:00:00Z, 0 events',
        EMPTY_WINDOW,
        'broken lines skipped: 0',
      ]);
      expect(activity.health.modelShare).toBeUndefined();
    }
  });
});
