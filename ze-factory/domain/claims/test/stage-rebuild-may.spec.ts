import { describe, expect, it } from '@rstest/core';
import { rebuildStageViews } from '../src/stage-rebuild.ts';
import { redIssue } from '../src/testkit/candidate-rig.ts';
import { boardOf, boardPull, pullSnapshot, rebuildRig } from './support/stage-rebuild-world.ts';

function pair() {
  const must = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
  const may = rebuildRig([redIssue(7)], [pullSnapshot(61, 7)], { 61: [] });
  const ports = { ...must.ports, tracker: { ...must.tracker, may: may.tracker } };
  return { must, may, ports };
}

const BOARD = boardOf([redIssue(7)], [boardPull(61, 7)]);

describe('stage rebuild uses the may view: unit tests generated from this BDD description: Given a tracker port with a may view that the adapter refuses while the REST budget is low, When the claim tick rebuilds the stage label of a drifted PR, Then the reads and the label copy go through the may view and not the must view, and a refused read leaves the key unseen with a backoff for the next try', () => {
  it('[GHS-01] the rebuild reads and copies through the may view (valid)', async () => {
    const { must, may, ports } = pair();
    await rebuildStageViews(ports, BOARD)({});
    expect(may.tracker.calls.map((call) => call.method)).toStrictEqual([
      'pullLabels',
      'issue',
      'labelPull',
    ]);
    expect(must.tracker.calls).toStrictEqual([]);
  });

  it('[GHS-02] a refused read leaves the key unseen and sets its backoff (invalid)', async () => {
    const { must, may, ports } = pair();
    may.tracker.failNext('pullLabels', 'rate-limited');
    const result = await rebuildStageViews(ports, BOARD)({});
    expect(result.kind).toBe('ok');
    expect([...must.memory.stageSeen]).toStrictEqual([]);
    expect([...must.memory.stageFailed.keys()]).toStrictEqual(['61@p1#7@i1']);
  });
});
