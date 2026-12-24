import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import { noteRefusals, pickRefusals } from '../src/pick-refusals.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const SLOT = 'mbp-worker-1';

function eventsOf(r: CandidateRig): readonly unknown[] {
  return r.log.events
    .filter((event) => event.event === 'pick-refused')
    .map((event) => event.detail);
}

describe('pick refusals: unit tests generated from this BDD description: Given a slot that claims nothing and a pick list that left items out, When the pass ends, Then one event names each reason with its count; the same set of reasons is not said again, a new reason is; and a slot that claims, or a list that left nothing out, writes no event', () => {
  it('[ADCA-117] an idle slot names why the list left an item out, once for each set of reasons (valid)', async () => {
    const r = candidateRig({ issues: [redIssue(7, ['stage:red', 'wait:owner'])] });
    await run(claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] }));
    expect(eventsOf(r)).toStrictEqual([{ reasons: { 'Waiting for owner': 1 } }]);
  });

  it('[ADCA-118] a slot that claims writes no event (invalid)', async () => {
    const r = candidateRig({
      issues: [redIssue(7), redIssue(8, ['stage:red', 'wait:owner'])],
      numbers: [7, 8],
    });
    await run(claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] }));
    expect(eventsOf(r)).toStrictEqual([]);
  });

  it('[ADCA-119] the same reasons are said once, a new reason is said, and no refusal says nothing (exceptional)', () => {
    const r = candidateRig();
    const none = pickRefusals();
    noteRefusals(r.ports, SLOT, none);
    const first = pickRefusals();
    first.trace.skip(1, 'b');
    first.trace.skip(2, 'b');
    noteRefusals(r.ports, SLOT, first);
    const again = pickRefusals();
    again.trace.skip(1, 'b');
    noteRefusals(r.ports, SLOT, again);
    again.trace.skip(3, 'a');
    noteRefusals(r.ports, SLOT, again);
    expect(eventsOf(r)).toStrictEqual([{ reasons: { b: 2 } }, { reasons: { b: 1, a: 1 } }]);
  });
});
