import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { BEAT_AT, comment, LIVE_LEASE, OTHER_AGENT } from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import type { TrackerComment } from '@better-effect/zf-model';

const PLAN_READY = 'PLAN READY round=1 planner=octo/mbp/planner-1 model=gpt-6-luna';

function verdict(word: string): string {
  return `VERDICT: ${word}\nROUND: 1\nstage=plan-review:facts round=1 reviewer=${OTHER_AGENT} model=grok-4.7 author-model=gpt-6-luna independence=cross-vendor sha=-`;
}

function planRig(body?: string): CandidateRig {
  const comments: readonly TrackerComment[] = [
    comment(1, '2026-12-18T08:00:10Z', PLAN_READY),
    ...(body === undefined ? [] : [comment(2, BEAT_AT, body)]),
  ];
  return candidateRig({
    issues: [redIssue(7, ['stage:plan-review'])],
    comments: { 7: comments },
  });
}

async function tick(r: CandidateRig): Promise<ClaimTick> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok') return panic(new Error(`no tick: ${result.kind}`));
  return result.value;
}

describe('runner and review categories: unit tests generated from this BDD description: Given an item in plan review, When a person reviewed or claimed one category of it by hand, Then the runner still claims the review as a whole, a category verdict does not count as the verdict of the review, and a live category claim holds the item', () => {
  it('[RVCT-01] [regression] claims the whole plan review when no category has a verdict (valid)', async () => {
    const r = planRig();
    const result = await tick(r);
    expect(
      result.claimed.map(({ issue, state, claimRef }) => ({ issue, state, claimRef })),
    ).toStrictEqual([{ issue: 7, state: 'plan-review', claimRef: 'claim/plan-review-7' }]);
  });

  it('[RVCT-02] [regression] claims the whole plan review when one category requested changes or approved (valid)', async () => {
    for (const word of ['CHANGES_REQUESTED', 'APPROVED']) {
      const result = await tick(planRig(verdict(word)));
      expect(result.claimed.map(({ state }) => state)).toStrictEqual(['plan-review']);
    }
  });

  it('[RVCT-03] [regression] leaves the item while a live claim of one category holds it (invalid)', async () => {
    const claim = `CLAIM stage=plan-review:facts worker=${OTHER_AGENT} model=grok-4.7 lease-until=${LIVE_LEASE} step=review-a-plan head=none run=${OTHER_AGENT}@20261218T095000Z`;
    const r = planRig(claim);
    const result = await tick(r);
    expect(result.claimed).toStrictEqual([]);
    expect(r.log.events.filter((event) => event.event === 'line-skipped')).toHaveLength(1);
  });
});
