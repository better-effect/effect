import { op, panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { TrackerError } from '@better-effect/zf-model';
import { sampleIssue } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import { STAGE_BUSY_CAP, STAGE_BUSY_LIMIT_MS, rebuildStageViews } from '../src/stage-rebuild.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import {
  OUTAGE,
  boardOf,
  boardPull,
  methods,
  portsWith,
  pullSnapshot,
  rebuild,
  rebuildRig,
  seven,
} from './support/stage-rebuild-world.ts';

describe('stage rebuild in a tick that claimed: unit tests generated from this BDD description. Given a claim tick that claimed an item and a board with drifted PRs, When the tick runs the stage rebuild, Then it repairs at most one PR within five seconds (ADSR-07), the next pass repairs the next PR until none is left (ADSR-17), a labelPull outage leaves the claim as it was and the PR unseen (ADSR-18), a pass that does not end in the busy limit logs stage-rebuild-timeout and keeps the claim (ADSR-19), and a cut inside the labels of one PR that leaves them half written is repaired by the next pass from fresh reads (ADSR-20)', () => {
  it('[ADSR-07] claimForFreeSlots that claims an item repairs at most one drifted PR, so a busy runner never starves the rebuild (valid)', async () => {
    const waiting = [8, 9, 10].map((n) => sampleIssue({ number: n, labels: ['stage:approval'] }));
    const r = candidateRig({
      issues: [redIssue(7), ...waiting],
      pulls: [61, 62, 63].map((n) => pullSnapshot(n, n - 53)),
      pullLabels: { 61: ['stage:plan'], 62: ['stage:plan'], 63: ['stage:plan'] },
      numbers: [7, 8, 9, 10],
      boardPulls: [61, 62, 63].map((n) => boardPull(n, n - 53, { labels: ['stage:plan'] })),
    });
    const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    if (result.kind !== 'ok') panic(new Error(`tick did not return: ${result.kind}`));
    expect(result.value.claimed).toHaveLength(1);
    expect(methods(r)).toContain('postComment');
    expect(methods(r).filter((name) => name === 'labelPull')).toHaveLength(1);
    expect([61, 62, 63].map((n) => r.tracker.pullLabelsOf(n))).toStrictEqual([
      ['stage:approval'],
      ['stage:plan'],
      ['stage:plan'],
    ]);
    expect(STAGE_BUSY_CAP).toBe(1);
    expect(STAGE_BUSY_LIMIT_MS).toBe(5000);
  });

  it('[ADSR-17] the busy cap repairs the next PR in the next pass until none is left, so no drifted PR waits for ever (valid)', async () => {
    const { issues, pulls, board } = seven();
    const r = rebuildRig(issues, pulls, {});
    for (let pass = 1; pass <= 7; pass += 1) {
      await rebuildStageViews(r.ports, board, STAGE_BUSY_LIMIT_MS, STAGE_BUSY_CAP)({});
      expect(methods(r).filter((name) => name === 'labelPull')).toHaveLength(pass);
    }
    await rebuildStageViews(r.ports, board, STAGE_BUSY_LIMIT_MS, STAGE_BUSY_CAP)({});
    expect(methods(r).filter((name) => name === 'labelPull')).toHaveLength(7);
    expect(pulls.map((pull) => r.tracker.pullLabelsOf(pull.number))).toStrictEqual(
      pulls.map(() => ['stage:red']),
    );
  });

  it('[ADSR-18] a labelPull outage in a claiming tick leaves the claim as it was and the PR unseen for the next pass (exceptional)', async () => {
    const waiting = sampleIssue({ number: 9, labels: ['stage:approval'] });
    const r = candidateRig({
      issues: [redIssue(7), waiting],
      pulls: [pullSnapshot(61, 9)],
      pullLabels: { 61: ['stage:plan'] },
      numbers: [7, 9],
      boardPulls: [boardPull(61, 9, { labels: ['stage:plan'] })],
    });
    r.tracker.failNext('labelPull', 'outage');
    const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    if (result.kind !== 'ok') panic(new Error(`tick did not return: ${result.kind}`));
    expect(result.value.claimed).toHaveLength(1);
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:plan']);
    expect(r.memory.stageSeen.size).toBe(0);
    expect(r.memory.stageFailed.size).toBe(1);
  });

  it('[ADSR-19] a claiming tick whose pass does not end in the busy limit logs stage-rebuild-timeout and keeps its claim (exceptional)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
    const slow = portsWith(r, {
      pullLabels: () =>
        op<{ errors: TrackerError }>('slow-pull-labels')(async (ctx) => {
          await ctx.sleep(60_000);
          return ctx.fail(OUTAGE);
        }),
    });
    const board = boardOf([redIssue(7)], [boardPull(61, 7)]);
    const result = await rebuildStageViews(slow, board, 20, STAGE_BUSY_CAP)({});
    expect(result.kind).toBe('ok');
    expect(r.log.events.map((event) => event.event)).toStrictEqual(['stage-rebuild-timeout']);
  });

  it('[ADSR-20] a cut inside labelPull that leaves the labels of a PR half written is repaired by the next pass from fresh reads, and the key is not marked seen by the cut (exceptional)', async () => {
    const r = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: ['stage:plan'] });
    const board = boardOf([redIssue(7)], [boardPull(61, 7, { labels: ['stage:plan'] })]);
    const cutting = portsWith(r, {
      labelPull: (number, change) =>
        op<{ errors: TrackerError }>('cut-label-pull')(async (ctx) => {
          await ctx.use(r.tracker.labelPull(number, { add: change.add, remove: [] }));
          await ctx.sleep(60_000);
        }),
    });
    const cut = await rebuildStageViews(cutting, board, 20)({});
    expect(cut.kind).toBe('ok');
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:plan', 'stage:red']);
    expect(r.memory.stageSeen.size).toBe(0);
    expect(r.memory.stageFailed.size).toBe(0);
    expect(r.log.events.map((event) => event.event)).toContain('stage-rebuild-timeout');
    await rebuild(r, board);
    expect(r.tracker.pullLabelsOf(61)).toStrictEqual(['stage:red']);
    expect(r.memory.stageSeen.size).toBe(1);
  });
});
