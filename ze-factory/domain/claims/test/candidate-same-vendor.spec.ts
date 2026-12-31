import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { comment } from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import { SAMPLE_AGENT, SAMPLE_SLOT, sampleVendorPolicy } from '@better-effect/zf-testkit';

const OTHER = 'octo/mbp/other';

function planOf(planner: string): CandidateRig {
  return candidateRig({
    issues: [redIssue(7, ['stage:plan-review'])],
    comments: {
      7: [
        comment(
          1,
          '2026-12-18T09:00:00Z',
          `PLAN READY round=1 planner=${planner} model=claude-opus-5-5`,
        ),
      ],
    },
  });
}

async function tick(r: CandidateRig, sameVendorReviewers: readonly string[]): Promise<ClaimTick> {
  const policy = {
    ...sampleVendorPolicy(),
    sameVendorReviewers,
    planReviewerOf: () => undefined,
  };
  const ports = { ...r.ports, policy };
  const result = await claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
  return result.value;
}

describe('candidate same vendor: unit tests generated from this BDD description: Given a free slot and a plan review whose plan a model of the vendor of the slot wrote, When claimForFreeSlots runs, Then the slot claims the review with the level same-vendor when the models file names that vendor as a same-vendor reviewer, and it gets no line when the file does not name it or when the slot wrote the plan', () => {
  it('[ADCA-105] a slot of a same-vendor reviewer claims the plan review of another worker of its vendor (valid)', async () => {
    const result = await tick(planOf(OTHER), ['claude']);
    expect(result.claimed).toHaveLength(1);
    expect(result.claimed[0]).toMatchObject({
      slot: SAMPLE_SLOT,
      issue: 7,
      state: 'plan-review',
      independence: 'same-vendor',
    });
  });

  it('[ADCA-106] a slot of a vendor that the file does not name gets no line (invalid)', async () => {
    for (const reviewers of [[], ['gpt']]) {
      const result = await tick(planOf(OTHER), reviewers);
      expect(result.claimed).toStrictEqual([]);
      expect(result.idle).toStrictEqual([SAMPLE_SLOT]);
    }
  });

  it('[ADCA-107] a slot of a same-vendor reviewer never reviews its own plan (exceptional)', async () => {
    const result = await tick(planOf(SAMPLE_AGENT), ['claude']);
    expect(result.claimed).toStrictEqual([]);
  });
});
