import { describe, expect, it } from '@rstest/core';
import { renderActivity } from '../src/activity-render.ts';
import type { EventSeed } from './support/events.ts';
import { activityOf, at } from './support/activity.ts';

function seed(clock: string, event: string, detail: EventSeed['detail'] = {}): EventSeed {
  return { at: at(clock), event, slot: 'w1', detail };
}

function board(clock: string, detail: EventSeed['detail'] = {}): EventSeed {
  return seed(clock, 'pr-lines', { openPrs: 70, merged: 0, lines: 68, free: 1, ...detail });
}

function started(clock: string, detail: EventSeed['detail'] = {}): EventSeed {
  return seed(clock, 'new-work-started', { issue: 9, missed: 0, unblocks: false, ...detail });
}

function shown(seeds: readonly EventSeed[]): readonly string[] {
  const lines = renderActivity(activityOf(seeds, '10:00:00', '12:00:00'));
  return lines.slice(lines.indexOf('Open PRs') + 1, lines.indexOf('Anomalies') - 1);
}

describe('pr flow: unit tests generated from this BDD description: Given the events pr-opened, pr-lines and new-work-started of a runner, When the report is built, Then each hour shows the PRs that this runner opened, the PRs that merged, the net, the open PRs of the newest board and how often new work started while the slot could take a line with a PR, the newest board shows why its lines wait and which gaps the team has, new work that frees a PR line is not missed, a fresh start shows how many started lines the slot left and why the others waited, and a log with no such event prints none', () => {
  it('[PRFL-01] each hour has its own row and the newest board gives the reasons and the gaps (valid)', () => {
    const gap = { issue: 8, state: 'code-review', why: 'no slot of another vendor' };
    const seeds = [
      seed('10:05:00', 'pr-opened', { pull: 1 }),
      seed('10:06:00', 'pr-opened', { pull: 2 }),
      board('10:10:00', { merged: 1 }),
      started('10:20:00'),
      started('10:21:00', { missed: 2 }),
      board('10:40:00', { openPrs: 71, merged: 2 }),
      board('11:05:00', {
        openPrs: 69,
        gaps: 1,
        noLine: 2,
        reasons: { cooldown: 1, 'Waiting for owner': 9 },
        gapIssues: [gap],
      }),
    ];
    expect(shown(seeds)).toStrictEqual([
      'hour               opened here  merged  net  open  new work  PR line missed  fresh  started left',
      '2026-12-24T10:00Z            2       3   -1    71         2               1      0             0',
      '2026-12-24T11:00Z            0       0    0    69         0               0      0             0',
      'newest board: 69 open PRs, 68 with a line, 1 free for a slot, 1 that no slot may take, 2 with no open issue',
      '  9  Waiting for owner',
      '  1  cooldown',
      '  gap in the team: #8 (code-review): no slot of another vendor',
    ]);
  });

  it('[PRFL-02] a missed line is an anomaly, and new work that frees a PR line is none (valid, invalid)', () => {
    const { anomalies, prFlow } = activityOf([
      started('10:20:00', { missed: 2 }),
      started('10:30:00', { missed: 3, unblocks: true }),
    ]);
    expect(prFlow.hours.map((hour) => [hour.newWork, hour.missed])).toStrictEqual([[2, 1]]);
    expect(anomalies.filter((each) => each.kind === 'new-work-first')).toStrictEqual([
      {
        kind: 'new-work-first',
        text: 'w1 started #9 while it could take 2 lines with an open PR',
      },
    ]);
  });

  it('[PRFL-04] a fresh start that leaves started lines is counted and is an anomaly, and one that a rule puts first is not (valid, invalid)', () => {
    const fresh = { progress: 'fresh', jumped: false, startedLeft: 0, startedWaiting: 1 };
    const seeds = [
      started('10:20:00', { ...fresh, startedLeft: 3 }),
      started('10:21:00', { ...fresh, startedLeft: 2 }),
      started('10:22:00', { ...fresh, startedLeft: 9, jumped: true }),
      started('10:23:00', { ...fresh, startedLeft: 8, unblocks: true }),
      started('10:24:00', { progress: 'returned', startedLeft: 0 }),
      started('10:25:00', { ...fresh, startedReasons: { 'Waiting for owner': 1 } }),
    ];
    const { anomalies, prFlow } = activityOf(seeds);
    expect(prFlow.hours.map((hour) => [hour.newWork, hour.fresh, hour.startedLeft])).toStrictEqual([
      [6, 5, 3],
    ]);
    expect(anomalies.filter((each) => each.kind === 'fresh-work-first')).toStrictEqual(
      [3, 2].map((count) => ({
        kind: 'fresh-work-first',
        text: `w1 started the fresh #9 while it could take ${String(count)} started lines`,
      })),
    );
    expect(shown(seeds).slice(2)).toStrictEqual([
      'newest fresh start: 1 started lines with no PR that the slot could not take',
      '  1  Waiting for owner',
    ]);
  });

  it('[PRFL-03] a log with no such event prints none, and an event of a wrong form gives zeros and no gap (exceptional)', () => {
    expect(shown([seed('10:20:00', 'board-read')])).toStrictEqual(['none']);
    const odd = { openPrs: 'x', merged: null, reasons: 4, gapIssues: [7, { issue: '8' }] };
    expect(shown([seed('10:20:00', 'pr-lines', odd)])).toStrictEqual([
      'hour               opened here  merged  net     open  new work  PR line missed  fresh  started left',
      '2026-12-24T10:00Z            0       0    0  unknown         0               0      0             0',
      'newest board: 0 open PRs, 0 with a line, 0 free for a slot, 0 that no slot may take, 0 with no open issue',
    ]);
  });
});
