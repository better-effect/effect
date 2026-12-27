import { describe, expect, it } from '@rstest/core';
import { callRowsOf, stepRowsOf } from '../src/call-rows.ts';
import { loopHealthLines, loopHealthOf } from '../src/loop-health.ts';
import { renderActivity } from '../src/activity-render.ts';
import { parseEvents } from '../src/events.ts';
import type { ReportEvent } from '../src/events.ts';
import { activityOf, at } from './support/activity.ts';
import { lineOf } from './support/events.ts';
import type { EventSeed } from './support/events.ts';

const GAUGES: EventSeed = Object.freeze({
  at: at('10:01:00'),
  event: 'gauges',
  detail: Object.freeze({
    lanes: { short: { waiting: 4 }, long: { waiting: 1 } },
    gh: { inFlight: 6 },
    loop: { max: 1200, use: 0.42 },
    children: 9,
  }),
});
const BLOCKED: EventSeed = Object.freeze({
  at: at('10:02:00'),
  event: 'loop-blocked',
  detail: Object.freeze({ ms: 700, from: 1, more: 2 }),
});
const CALLS: EventSeed = Object.freeze({
  at: at('10:03:00'),
  event: 'call-times',
  detail: Object.freeze({
    from: 1000,
    calls: [
      ['git.fetch', 0, 2000],
      ['gh.issues.list', 5, 300],
      ['git.fetch', 9, 1000],
    ],
    dropped: 3,
  }),
});

function eventsOf(...seeds: readonly EventSeed[]): readonly ReportEvent[] {
  return parseEvents(seeds.map(lineOf).join('\n')).events;
}

describe('the loop and the calls in the report: unit tests generated from this BDD description: Given the gauges, the blocked loops and the calls of a window, When the report is made, Then it has the largest lag, use, count of child processes and queue, the blocks and the calls by kind; Given none of them, Then the report has no such part; Given broken values, Then they count as nothing', () => {
  it('[LHLT-01] the part has the largest gauges, the blocks and the calls with the longest sum first (valid)', () => {
    const health = loopHealthOf(eventsOf(GAUGES, BLOCKED, CALLS));
    expect(health).toMatchObject({
      gauges: 1,
      lagMs: 1200,
      use: 0.42,
      children: 9,
      inFlight: 6,
      blocks: 3,
      blockedMs: 700,
      longestBlockMs: 700,
      dropped: 3,
    });
    expect(health?.calls).toStrictEqual([
      { kind: 'git.fetch', count: 2, totalMs: 3000, longestMs: 2000 },
      { kind: 'gh.issues.list', count: 1, totalMs: 300, longestMs: 300 },
    ]);
    const lines = loopHealthLines(health).join('\n');
    expect(lines).toContain('blocked loop: 3 times');
    expect(lines).toContain('waiting jobs: short 4, long 1');
    expect(lines).toContain('not kept: 3');
    expect(renderActivity(activityOf([GAUGES, CALLS])).join('\n')).toContain('Loop and calls');
  });

  it('[LHLT-02] a window with none of these events has no such part (invalid)', () => {
    expect(loopHealthOf(eventsOf({ at: at('10:00:00'), event: 'pool-made' }))).toBeUndefined();
    expect(loopHealthLines(undefined)).toStrictEqual([]);
    const other = { at: at('10:01:00'), event: 'board-read', detail: {} };
    expect(renderActivity(activityOf([other])).join('\n')).not.toContain('Loop and calls');
  });

  it('[LHLT-03] broken values count as nothing (exceptional)', () => {
    const broken = eventsOf(
      { ...GAUGES, detail: { lanes: { short: 4 }, gh: 'x', loop: [], children: 'nine' } },
      { ...GAUGES, detail: {} },
      { ...CALLS, detail: { from: 'x', calls: [['git.fetch', 0, 1]] } },
      { ...CALLS, detail: { from: 1, calls: 'none' } },
    );
    expect(loopHealthOf(broken)).toMatchObject({ lagMs: 0, children: 0, waiting: [], calls: [] });
  });

  it('[CROW-01] a call with a kind of the closed form is placed, and any other row is left out (valid, invalid)', () => {
    const row = (calls: unknown): ReportEvent | undefined =>
      eventsOf({ ...CALLS, detail: { from: 1000, calls } })[0];
    const good = row([['git.fetch', 5, 20], ['rm -rf /', 0, 1], ['gh.x', 0, -1], 7, ['gh.y']]);
    expect(good === undefined ? [] : callRowsOf(good)).toStrictEqual([
      { kind: 'git.fetch', from: 1005, to: 1025 },
    ]);
  });

  it('[CROW-02] a line with no start has no placed step (exceptional)', () => {
    const [old] = eventsOf({ at: at('10:00:00'), event: 'op-times', detail: { steps: { a: 1 } } });
    expect(old === undefined ? undefined : stepRowsOf(old)).toStrictEqual([]);
  });
});
