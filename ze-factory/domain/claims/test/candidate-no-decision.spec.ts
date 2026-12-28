import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { PICK_STATES, statesOf } from '../src/pick-states.ts';
import { workerOf } from '../src/candidate-worker.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import { sampleSlot, sampleState, sampleVendorPolicy } from '@better-effect/zf-testkit';

const HAIKU = 'claude-haiku-5-5';
const OPUS = 'claude-opus-5-5';
const HAIKU_SLOT = sampleSlot({
  slot: 'mbp-worker-1',
  agentId: 'octo/mbp/mbp-worker-1',
  model: HAIKU,
  vendor: 'claude',
});
const OPUS_SLOT = sampleSlot({
  slot: 'mbp-worker-2',
  agentId: 'octo/mbp/mbp-worker-2',
  model: OPUS,
  vendor: 'claude',
  terminal: { name: 'mbp-worker-2', address: 't2' },
});
const GPT_SLOT = sampleSlot({
  slot: 'mbp-worker-3',
  agentId: 'octo/mbp/mbp-worker-3',
  model: 'gpt-6-luna',
  vendor: 'gpt',
  terminal: { name: 'mbp-worker-3', address: 't3' },
});

function decisionRig(slots: readonly (typeof HAIKU_SLOT)[]): CandidateRig {
  return candidateRig({
    state: sampleState({ slots: [...slots] }),
    issues: [
      {
        ...redIssue(7, ['kind:decision', 'stage:decide']),
        body: 'The question.\nAsker-vendor: gpt',
      },
    ],
  });
}

async function tick(
  r: CandidateRig,
  noDecision: readonly string[] | undefined,
): Promise<ClaimTick> {
  const ports = noDecision === undefined ? r.ports : { ...r.ports, noDecision };
  const result = await claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
  return result.value;
}

function takenBy(ticked: ClaimTick): readonly (readonly [string, number, string])[] {
  return ticked.claimed.map((claimed) => [claimed.slot, claimed.issue, claimed.state]);
}

function reads(r: CandidateRig): number {
  return r.tracker.calls.filter((call) => call.method === 'issue').length;
}

describe('no decision for excluded models: unit tests generated from this BDD description: Given a list of models that take no decision and free slots of several models, When the runner lists the candidates of each slot, Then a slot of a listed model gets no line in decide and no board work for it, every other state stays for it, a slot of another model of the same vendor and a slot of another vendor still get the decide line, and an empty or missing list changes nothing (ADCA-ND-01 to ADCA-ND-08)', () => {
  it('[ADCA-ND-01] statesOf gives every state and decide for a model that is not listed, and the work states only for a listed model (valid)', () => {
    expect(statesOf(OPUS, [HAIKU])).toStrictEqual(PICK_STATES);
    expect(statesOf(HAIKU, [HAIKU])).toStrictEqual(
      PICK_STATES.filter((state) => state !== 'decide'),
    );
    expect(statesOf(HAIKU, [HAIKU])).toContain('merge');
    expect(statesOf(HAIKU)).toStrictEqual(PICK_STATES);
    expect(statesOf(HAIKU, [])).toStrictEqual(PICK_STATES);
  });

  it('[ADCA-ND-02] a model id that only starts like a listed id is not listed (invalid)', () => {
    expect(statesOf('claude-haiku-5-5-fast', [HAIKU])).toStrictEqual(PICK_STATES);
    expect(statesOf('Claude-Haiku-5-5', [HAIKU])).toStrictEqual(PICK_STATES);
    expect(statesOf('', [HAIKU])).toStrictEqual(PICK_STATES);
  });

  it('[ADCA-ND-03] workerOf gives the worker of a listed model no decide state and keeps its model and vendor (valid)', () => {
    const listed = workerOf(HAIKU_SLOT, sampleVendorPolicy(), [HAIKU]);
    expect(listed.states).not.toContain('decide');
    expect(listed.model).toBe(HAIKU);
    expect(listed.vendor).toBe('claude');
    expect(workerOf(OPUS_SLOT, sampleVendorPolicy(), [HAIKU]).states).toContain('decide');
    expect(workerOf(HAIKU_SLOT, sampleVendorPolicy()).states).toContain('decide');
  });

  it('[ADCA-ND-04] with no list the slot of the listed model claims the decide line and reads its snapshot (valid)', async () => {
    const r = decisionRig([HAIKU_SLOT]);
    const result = await tick(r, undefined);
    expect(takenBy(result)).toStrictEqual([['mbp-worker-1', 7, 'decide']]);
    expect(reads(r)).toBeGreaterThan(0);
  });

  it('[ADCA-ND-05] with the list set the slot of the listed model gets no line and no snapshot read (valid)', async () => {
    const r = decisionRig([HAIKU_SLOT]);
    const result = await tick(r, [HAIKU]);
    expect(result.claimed).toStrictEqual([]);
    expect(reads(r)).toBe(0);
  });

  it('[ADCA-ND-06] with the list set a slot of another model of the same vendor still gets the decide line, and so does a slot of another vendor (valid)', async () => {
    const r = decisionRig([HAIKU_SLOT, OPUS_SLOT, GPT_SLOT]);
    const result = await tick(r, [HAIKU]);
    expect(takenBy(result)).toStrictEqual([['mbp-worker-2', 7, 'decide']]);
  });

  it('[ADCA-ND-07] with the list set the slot of the listed model still takes a line in another state (valid)', async () => {
    const r = candidateRig({
      state: sampleState({ slots: [HAIKU_SLOT] }),
      issues: [redIssue(7)],
    });
    const result = await tick(r, [HAIKU]);
    expect(takenBy(result)).toStrictEqual([['mbp-worker-1', 7, 'red']]);
  });

  it('[ADCA-ND-08] a list that names a model of no slot changes nothing (exceptional)', async () => {
    const r = decisionRig([HAIKU_SLOT]);
    const result = await tick(r, ['gpt-6-luna', 'no-such-model']);
    expect(takenBy(result)).toStrictEqual([['mbp-worker-1', 7, 'decide']]);
  });

  it('[ADCA-ND-09] workerOf keeps only the stages of the line of the slot, and a listed model still gets no decide state (valid)', () => {
    const policy = sampleVendorPolicy();
    expect(workerOf(OPUS_SLOT, policy, [], ['plan', 'plan-review']).states).toStrictEqual([
      'plan',
      'plan-review',
    ]);
    expect(workerOf(HAIKU_SLOT, policy, [HAIKU], ['green', 'decide']).states).toStrictEqual([
      'green',
    ]);
    expect(workerOf(OPUS_SLOT, policy, [], undefined).states).toStrictEqual(PICK_STATES);
  });

  it('[ADCA-ND-10] a slot whose line has the stage plan takes no red line, and a slot whose line has the stage red takes it (valid)', async () => {
    const r = candidateRig({
      state: sampleState({ slots: [HAIKU_SLOT, OPUS_SLOT] }),
      issues: [redIssue(7)],
    });
    const stages = new Map([
      ['mbp-worker-1', ['plan']],
      ['mbp-worker-2', ['red', 'green']],
    ]);
    const ports = { ...r.ports, slotStates: (slot: string) => stages.get(slot) };
    const result = await claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] })({});
    if (result.kind !== 'ok') return panic(new Error(`no tick: ${result.kind}`));
    expect(takenBy(result.value)).toStrictEqual([['mbp-worker-2', 7, 'red']]);
    return undefined;
  });
});
