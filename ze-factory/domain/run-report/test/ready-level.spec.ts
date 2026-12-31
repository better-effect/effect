import { describe, expect, it } from '@rstest/core';
import { renderActivity } from '../src/activity-render.ts';
import { READY_SLICES } from '../src/ready-level.ts';
import type { EventSeed } from './support/events.ts';
import { activityOf, at, ended } from './support/activity.ts';

function ready(clock: string, name: string, detail: Readonly<Record<string, unknown>>): EventSeed {
  return { at: at(clock), event: `ready-${name}`, detail: { issue: 7, state: 'plan', ...detail } };
}

const HOUR: readonly EventSeed[] = Object.freeze([
  ready('10:00:00', 'made', { ms: 5000, level: 10 }),
  ready('10:30:00', 'adopted', { savedMs: 60_000, orderMs: 6000, level: 5 }),
  ready('10:40:00', 'adopted', { savedMs: 40_000, orderMs: 8000, level: 5 }),
  ready('10:45:00', 'missed', { orderMs: 70_000, level: 5 }),
  ready('10:50:00', 'stale', { why: 'main moved', level: 5 }),
  ready('10:55:00', 'dropped', { why: 'left the list', level: 5 }),
]);

describe('ready buffer in the report: unit tests generated from this BDD description: Given the ready events of a window, When the activity is built and shown, Then the made, adopted, missed, stale and dropped items are counted, the adopt rate is the adopted share of all orders, the level is told as a mean over equal parts of the window, and a log with no ready event shows no such part', () => {
  it('[RBR-01] the counts, the rate, the medians and the level over time come from the events (valid)', () => {
    const part = activityOf(HOUR).director.ready;
    expect(part).toMatchObject({ made: 1, adopted: 2, missed: 1, stale: 1, dropped: 1 });
    expect(part?.adoptRate).toBeCloseTo(2 / 3);
    expect(part?.savedMs).toBe(50_000);
    expect(part?.adoptedOrderMs).toBe(7000);
    expect(part?.missedOrderMs).toBe(70_000);
    expect(part?.levels).toHaveLength(READY_SLICES);
    expect(part?.levels[0]).toBeCloseTo(10);
    expect(part?.levels.at(-1)).toBeCloseTo(5);
  });

  it('[RBR-02] the report shows the level and the adopt rate (valid)', () => {
    const text = renderActivity(activityOf(HOUR)).join('\n');
    expect(text).toContain('Ready buffer');
    expect(text).toContain('adopt rate: 66.7%, median time saved: 50.0 s');
    expect(text).toContain('7.0 s with a ready item, 70.0 s without');
    expect(text).toContain('mean level, oldest first: 10.0 ');
  });

  it('[RBR-03] a log with no ready event has no such part (invalid)', () => {
    const activity = activityOf([ended('10:25:00')]);
    expect('ready' in activity.director).toBe(false);
    expect(renderActivity(activity).join('\n')).not.toContain('Ready buffer');
  });

  it('[RBR-04] items that were made and never claimed have no rate, and an event with no level does not break the level (exceptional)', () => {
    const part = activityOf([
      ready('10:00:00', 'made', { ms: 1, level: 1 }),
      ready('10:10:00', 'held', { why: 'github-budget' }),
    ]).director.ready;
    expect(part?.adoptRate).toBeUndefined();
    expect(part?.savedMs).toBeUndefined();
    expect(part?.levels.at(-1)).toBeCloseTo(1);
  });
});
