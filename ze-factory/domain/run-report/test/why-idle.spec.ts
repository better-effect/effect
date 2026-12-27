import { describe, expect, it } from '@rstest/core';
import { renderActivity } from '../src/activity-render.ts';
import type { EventSeed } from './support/events.ts';
import { activityOf, at, timeOf } from './support/activity.ts';

const ROOTS = [
  { issue: 41, code: 'no-stage', holds: 17 },
  { issue: 52, code: 'open-decision', holds: 6 },
];

function stalled(clock: string, patch: Readonly<Record<string, unknown>> = {}): EventSeed {
  return {
    at: at(clock),
    event: 'flow-stalled',
    detail: {
      minutes: 10,
      openPrs: 72,
      limit: 15,
      issues: 68,
      reasons: { 'wait-owner': 10, 'blocker-no-stage': 19 },
      rootCount: 45,
      roots: ROOTS,
      ...patch,
    },
  };
}

function moving(clock: string): EventSeed {
  return { at: at(clock), event: 'flow-moving', detail: { minutes: 30, slots: 1 } };
}

function whyIdle(seeds: readonly EventSeed[], from?: string): readonly string[] {
  const lines = renderActivity(activityOf(seeds, from));
  return lines.slice(lines.indexOf('Why idle') + 1, lines.indexOf('Waits for the owner') - 1);
}

describe('why idle: unit tests generated from this BDD description: Given the stall events of a runner, When the report is built, Then a stall starts when no more slots than the limit held a run and ends when more slots do or the runner stops, it shows the counts and the roots of its newest event, a stall that ended before the window is left out, no stall prints none, a detail of a wrong form gives no root, and the unblock passes of a stall show what the director took and what it left', () => {
  it('[WHY-01] a stall that ended shows its length, the reasons with the largest first and the roots of the newest event (valid)', () => {
    const seeds = [
      stalled('10:20:00', { roots: [] }),
      stalled('10:30:00', { minutes: 20 }),
      moving('10:40:00'),
    ];
    expect(whyIdle(seeds)).toStrictEqual([
      'no slot held a run since 2026-12-24T10:10:00Z, 30.0 min: open PRs 72, the limit is 15',
      '  issues with an open PR: 68 (blocker-no-stage 19, wait-owner 10)',
      '  what holds them back, the 2 largest of 45:',
      '    #41 no-stage, holds back 17',
      '    #52 open-decision, holds back 6',
    ]);
  });

  it('[WHY-02] a stall with no end runs to the end of the window, and a stop of the runner ends one (valid)', () => {
    expect(whyIdle([stalled('10:20:00')])[0]).toContain('50.0 min so far');
    const stop: EventSeed = { at: at('10:25:00'), event: 'stop-ended', detail: { kind: 'now' } };
    const { stalls } = activityOf([stalled('10:20:00'), stop, stalled('10:50:00')]);
    expect(stalls.map((each) => [each.from, each.to, each.open])).toStrictEqual([
      [timeOf('10:10:00'), timeOf('10:25:00'), false],
      [timeOf('10:40:00'), timeOf('11:00:00'), true],
    ]);
  });

  it('[WHY-05] a stall with some runs names the most slots that held one (valid)', () => {
    expect(whyIdle([stalled('10:20:00', { maxRuns: 2 })])[0]).toBe(
      'at most 2 slots held a run since 2026-12-24T10:10:00Z, 50.0 min so far: open PRs 72, the limit is 15',
    );
  });

  it('[WHY-06] the takes of all passes and the reasons of the newest pass stay with the stall, also after a new picture (valid)', () => {
    const take = (clock: string, issue: number, holds: number): EventSeed => ({
      at: at(clock),
      event: 'unblock-take',
      detail: { issue, holds },
    });
    const pass = (clock: string, detail: Readonly<Record<string, unknown>>): EventSeed => ({
      at: at(clock),
      event: 'unblock-pass',
      detail,
    });
    const lines = whyIdle([
      stalled('10:20:00'),
      take('10:20:10', 41, 17),
      pass('10:20:20', { reasons: { 'wait-owner': 9 } }),
      stalled('10:24:00', { roots: [] }),
      take('10:24:10', 43, 2),
      pass('10:24:20', { reasons: { 'no-priority': 1, 'wait-owner': 2 } }),
    ]);
    expect(lines.slice(3)).toStrictEqual([
      '  the director took into plan: #41 (holds back 17), #43 (holds back 2)',
      '  roots that the director did not take: wait-owner 2, no-priority 1',
    ]);
  });

  it('[WHY-07] a pass that did not run shows why, and a take with no issue or with no stall shows nothing (invalid, exceptional)', () => {
    const missed: EventSeed = {
      at: at('10:21:00'),
      event: 'unblock-pass',
      detail: { reasons: {}, why: 'no-lease' },
    };
    const bare: EventSeed = { at: at('10:21:30'), event: 'unblock-take', detail: {} };
    expect(whyIdle([stalled('10:20:00', { roots: [] }), missed, bare]).slice(3)).toStrictEqual([
      '  the last unblock pass did not run: no-lease',
    ]);
    expect(whyIdle([missed, bare])).toStrictEqual(['none']);
  });

  it('[WHY-03] no stall, a moving event alone and a stall that ended before the window print none (invalid)', () => {
    expect(whyIdle([moving('10:20:00')])).toStrictEqual(['none']);
    const old = [stalled('10:10:00'), moving('10:15:00'), moving('10:40:00')];
    expect(whyIdle(old, '10:30:00')).toStrictEqual(['none']);
  });

  it('[WHY-04] a detail with no counts and with roots of a wrong form gives zeros and no root (exceptional)', () => {
    const roots = [{ issue: '41', code: 'no-stage', holds: 1 }, 7];
    const [row] = activityOf([stalled('10:20:00', { roots })]).stalls;
    expect(row?.roots).toStrictEqual([]);
    const bare: EventSeed = { at: at('10:20:00'), event: 'flow-stalled', detail: {} };
    expect(whyIdle([bare])).toStrictEqual([
      'no slot held a run since 2026-12-24T10:20:00Z, 40.0 min so far: open PRs 0, the limit is 0',
      '  issues with an open PR: 0',
      '  what holds them back, the 0 largest of 0:',
    ]);
  });
});
