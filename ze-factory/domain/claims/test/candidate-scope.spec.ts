import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { LIVE_LEASE, claimBody, comment } from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { releasedLine } from '@better-effect/zf-process-rules';

const GROK_SLOT = sampleSlot({
  slot: 'mbp-worker-1',
  agentId: 'octo/mbp/mbp-worker-1',
  model: 'grok-5',
  vendor: 'grok',
});
const GPT_SLOT = sampleSlot({
  slot: 'mbp-worker-2',
  agentId: 'octo/mbp/mbp-worker-2',
  model: 'gpt-6-luna',
  vendor: 'gpt',
  terminal: { name: 'mbp-worker-2', address: 't2' },
});
const PLAN_OF_CLAUDE = 'PLAN READY round=1 planner=octo/mbp/other model=claude-opus-5-5';

function rigOf(comments: readonly string[], labels: readonly string[]): CandidateRig {
  return candidateRig({
    state: sampleState({ slots: [GROK_SLOT, GPT_SLOT] }),
    issues: [redIssue(7, labels)],
    comments: {
      7: comments.map((body, index) => comment(index + 1, '2026-12-18T09:00:00Z', body)),
    },
  });
}

async function tick(r: CandidateRig): Promise<ClaimTick> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
  return result.value;
}

function reads(r: CandidateRig): number {
  return r.tracker.calls.filter((call) => call.method === 'issue').length;
}

function codes(r: CandidateRig): readonly unknown[] {
  return r.log.events
    .filter((event) => event.event === 'line-skipped')
    .map((event) => event.detail?.['code']);
}

describe('candidate scope: unit tests generated from this BDD description: Given two free slots of two vendors and one line, When the first slot is refused by a rule about the worker, Then the line goes back to the other slots of the tick, and When it is refused by a rule about the item, Then it stays reserved', () => {
  it('[ADCA-70] two free slots of two vendors: the Grok slot is refused by the vendor rule and the GPT slot claims the same line in the same tick (valid)', async () => {
    const r = rigOf([PLAN_OF_CLAUDE], ['stage:plan-review']);
    const result = await tick(r);
    expect(result.claimed.map((claimed) => [claimed.slot, claimed.issue])).toStrictEqual([
      ['mbp-worker-2', 7],
    ]);
    expect(codes(r)).toStrictEqual(['vendor-rule']);
  });

  it('[ADCA-71] a line skipped for the item stays reserved for the other slots of the tick (valid)', async () => {
    const r = candidateRig({
      state: sampleState({ slots: [GROK_SLOT, GPT_SLOT] }),
      issues: [{ ...redIssue(7), body: 'Depends on #9' }, redIssue(9, ['stage:plan'])],
    });
    const result = await tick(r);
    expect(result.claimed).toStrictEqual([]);
    expect(
      r.log.events
        .filter((event) => event.event === 'line-skipped')
        .map((event) => [event.detail?.['code'], event.detail?.['why']]),
    ).toStrictEqual([['blocker', 'dependency added from the Depends on line']]);
    expect(r.memory.passes.get('mbp-worker-2')?.skips).toStrictEqual(new Map([['live-claim', 1]]));
  });

  it('[ADCA-72] a line that the eligibility could not judge for one slot goes back to the other slots (exceptional)', async () => {
    const r = rigOf(['PLAN READY round=1'], ['stage:plan-review']);
    const result = await tick(r);
    expect(result.claimed).toStrictEqual([]);
    expect(reads(r)).toBe(1);
    expect(codes(r)).toStrictEqual(['unknown', 'unknown']);
  });

  it('[ADCA-95] an ended hand-off deferral that a vendor refusal consumed does not make the next slot wait again in the same tick (valid)', async () => {
    const handoff = releasedLine({
      stage: 'plan-review',
      worker: 'octo/mbp/other',
      leaseUntil: 'none',
      reason: 'handoff',
      run: 'old',
    });
    const claim = claimBody({
      stage: 'plan-review',
      run: 'old',
      leaseUntil: LIVE_LEASE,
      worker: 'octo/mbp/other',
    });
    const r = candidateRig({
      state: sampleState({ slots: [GROK_SLOT, GPT_SLOT] }),
      issues: [redIssue(7, ['stage:plan-review'])],
      comments: {
        7: [
          comment(1, '2026-12-18T08:00:00Z', PLAN_OF_CLAUDE),
          comment(2, '2026-12-18T08:30:00Z', claim),
          comment(3, '2026-12-18T09:55:00Z', handoff),
        ],
      },
    });
    r.memory.deferrals.set(7, { until: r.clock.now() - 1_000, why: 'handoff', claimId: undefined });
    const result = await tick(r);
    expect(result.claimed.map((claimed) => [claimed.slot, claimed.issue])).toStrictEqual([
      ['mbp-worker-2', 7],
    ]);
    expect(codes(r)).toStrictEqual(['vendor-rule']);
  });
});
