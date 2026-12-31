import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { Deferral } from '../src/candidate-check.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

async function tickWith(r: CandidateRig, deferral: Deferral): Promise<void> {
  r.memory.deferrals.set(7, deferral);
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
}

function gapRig(): CandidateRig {
  return candidateRig({
    issues: [{ ...redIssue(7), body: 'Depends on #9' }, redIssue(9, ['stage:plan'])],
  });
}

describe('candidate deferral memory: unit tests generated from this BDD description: Given a line with a deferral in the memory of the walk, When the walk reads the line after the deferral time and the line is not claimed, Then the ended deferral leaves the memory so the next hand-off waits one minute again, and a deferral that still runs stays', () => {
  it('[ADCA-73] a hand-off deferral that ended is removed when the line is read, so the next hand-off waits one minute again (valid)', async () => {
    const r = gapRig();
    await tickWith(r, { until: r.clock.now() - 1_000, why: 'handoff', claimId: undefined });
    expect(r.memory.deferrals.has(7)).toBe(false);
  });

  it('[ADCA-74] a released-ref deferral that ended is removed when the line is read (valid)', async () => {
    const r = gapRig();
    await tickWith(r, { until: r.clock.now() - 1_000, why: 'released-ref', claimId: 500 });
    expect(r.memory.deferrals.has(7)).toBe(false);
  });

  it('[ADCA-75] a deferral that still runs stays in the memory and gives no early claim (invalid)', async () => {
    const r = gapRig();
    const live: Deferral = { until: r.clock.now() + 30_000, why: 'handoff', claimId: undefined };
    await tickWith(r, live);
    expect(r.memory.deferrals.get(7)).toStrictEqual(live);
  });
});
