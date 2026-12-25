import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import { pickRefusals } from '../src/pick-refusals.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

function eventsOf(r: CandidateRig): readonly unknown[] {
  return r.log.events.filter((event) => event.event === 'pick-empty').map((event) => event.detail);
}

describe('pick refusals: unit tests generated from this BDD description: Given a slot that claims nothing and a pick list that left items out, When the pass ends, Then the one event pick-empty of the pass names each reason with its count; a slot that claims writes no event; and a new count starts empty and holds each reason once with its number, and the newest progress of each item', () => {
  it('[ADCA-117] an idle slot names why the list left an item out in its one pick-empty event (valid)', async () => {
    const r = candidateRig({ issues: [redIssue(7, ['stage:red', 'wait:owner'])] });
    await run(claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] }));
    expect(eventsOf(r)).toStrictEqual([
      { lines: 0, skips: { 'empty-list': 1 }, reasons: { 'Waiting for owner': 1 } },
    ]);
  });

  it('[ADCA-118] a slot that claims writes no event (invalid)', async () => {
    const r = candidateRig({
      issues: [redIssue(7), redIssue(8, ['stage:red', 'wait:owner'])],
      numbers: [7, 8],
    });
    await run(claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] }));
    expect(eventsOf(r)).toStrictEqual([]);
  });

  it('[ADCA-119] a count holds each reason with its number, a second count starts empty, and a conflict is no reason (exceptional)', () => {
    const first = pickRefusals();
    first.trace.skip(1, 'b');
    first.trace.skip(2, 'b');
    first.trace.skip(3, 'a');
    first.trace.conflict(4);
    expect(Object.fromEntries(first.counts)).toStrictEqual({ b: 2, a: 1 });
    expect(pickRefusals().counts.size).toBe(0);
    first.trace.progress?.(1, 'fresh');
    first.trace.progress?.(1, 'returned');
    expect(Object.fromEntries(first.progress)).toStrictEqual({ 1: 'returned' });
    expect(pickRefusals().progress.size).toBe(0);
  });
});
