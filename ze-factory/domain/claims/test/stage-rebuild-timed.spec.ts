import { panic } from '@better-effect/kernel';
import { GhRateLimitError } from '@better-effect/tools-pick';
import { describe, expect, it } from '@rstest/core';
import { isoOf } from '@better-effect/zf-model';
import {
  sampleIssue,
  sampleRun,
  sampleSlot,
  sampleState,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import { STAGE_REBUILD_EVERY_MS } from '../src/stage-rebuild.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig, CandidateSeed } from '../src/testkit/candidate-rig.ts';
import { boardPull, methods, pullSnapshot } from './support/stage-rebuild-world.ts';

function busy(patch: Partial<CandidateSeed> = {}): CandidateRig {
  const waiting = [8, 9].map((n) => sampleIssue({ number: n, labels: ['stage:approval'] }));
  return candidateRig({
    state: sampleState({
      slots: [sampleSlot({ phase: 'running', run: sampleRun({ issue: 7 }) })],
    }),
    issues: [redIssue(7), ...waiting],
    pulls: [61, 62].map((n) => pullSnapshot(n, n - 53)),
    pullLabels: { 61: ['stage:plan'], 62: ['stage:plan'] },
    numbers: [7, 8, 9],
    boardPulls: [61, 62].map((n) => boardPull(n, n - 53, { labels: ['stage:plan'] })),
    ...patch,
  });
}

async function tick(r: CandidateRig): Promise<void> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok') panic(new Error(`tick did not return: ${result.kind}`));
}

function repaired(r: CandidateRig): number {
  return methods(r).filter((name) => name === 'labelPull').length;
}

describe('timed stage rebuild: unit tests generated from this BDD description: Given a runner whose slots are all busy, When the claim tick runs every minute, Then a drifted PR is repaired by the rebuild every 10 minutes, a hold stops it, and a board read that fails writes one event and sets no pick time; When a slot is free and finds nothing, Then one pass repairs 5 PRs, or as many as stageViews.perPass says, where 0 is all of them', () => {
  it('[ADSR-32] with all slots busy a drifted PR is repaired by the 10-minute rebuild, one PR at a time (valid)', async () => {
    const r = busy();
    await tick(r);
    expect(repaired(r)).toBe(0);
    await r.clock.advance(STAGE_REBUILD_EVERY_MS - 60_000);
    await tick(r);
    expect(repaired(r)).toBe(0);
    await r.clock.advance(60_000);
    await tick(r);
    expect(repaired(r)).toBe(1);
    await r.clock.advance(STAGE_REBUILD_EVERY_MS);
    await tick(r);
    expect(repaired(r)).toBe(2);
    expect([61, 62].map((n) => r.tracker.pullLabelsOf(n))).toStrictEqual([
      ['stage:approval'],
      ['stage:approval'],
    ]);
  });

  it('[ADSR-33] a hold stops the timed rebuild (invalid)', async () => {
    const r = busy({
      state: sampleState({
        slots: [sampleSlot({ phase: 'running', run: sampleRun({ issue: 7 }) })],
        hold: { at: isoOf(SAMPLE_TIME), by: 'stop-flag' },
      }),
    });
    await tick(r);
    await r.clock.advance(STAGE_REBUILD_EVERY_MS);
    await tick(r);
    expect(repaired(r)).toBe(0);
  });

  it('[ADSR-34] a failed board read of the timed rebuild sets no pick time and writes one event (exceptional)', async () => {
    const r = busy({ failure: new GhRateLimitError({ message: 's', transient: true }) });
    await tick(r);
    await r.clock.advance(STAGE_REBUILD_EVERY_MS);
    await tick(r);
    expect(repaired(r)).toBe(0);
    expect(
      r.log.events.filter((event) => event.event === 'stage-rebuild-board-failed'),
    ).toHaveLength(1);
    expect(r.cell.get().slots.map((slot) => slot.nextPickAt ?? null)).toStrictEqual([null]);
  });

  it('[ADSR-41] a tick that claims nothing repairs 5 PRs with no key, 2 with perPass 2, and all 7 with perPass 0 (valid, exceptional)', async () => {
    const issues = [8, 9, 10, 11, 12, 13, 14];
    const repairedWith = async (perPass?: number): Promise<number> => {
      const r = busy({
        state: sampleState({ slots: [sampleSlot()] }),
        issues: issues.map((n) => sampleIssue({ number: n, labels: ['stage:approval'] })),
        pulls: issues.map((n) => pullSnapshot(n + 53, n)),
        pullLabels: Object.fromEntries(issues.map((n) => [n + 53, ['stage:plan']])),
        numbers: issues,
        boardPulls: issues.map((n) => boardPull(n + 53, n, { labels: ['stage:plan'] })),
      });
      const stageViews = perPass === undefined ? {} : { stageViews: { perPass } };
      await tick({ ...r, ports: { ...r.ports, ...stageViews } });
      return repaired(r);
    };
    expect(await repairedWith()).toBe(5);
    expect(await repairedWith(2)).toBe(2);
    expect(await repairedWith(0)).toBe(7);
  });
});
