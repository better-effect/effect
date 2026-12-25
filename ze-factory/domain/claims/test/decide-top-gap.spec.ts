import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { IssueSnapshot, SlotRecord } from '@better-effect/zf-model';
import { sampleSlot, sampleState, sampleVendorPolicy } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import { decideGapOf } from '../src/decide-gap.ts';
import type { DecideGap } from '../src/decide-gap.ts';
import { workerOf } from '../src/candidate-worker.ts';
import { PICK_STATES, statesOf } from '../src/pick-states.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import { comment } from '../src/testkit/claim-rig.ts';

const OPUS = 'claude-opus-5-6';
const ASTRA = 'gpt-6.3-astra';
const LUNA = 'gpt-6-luna';
const TOP = ['opus', 'fable', 'astra'];
const POLICY = { ...sampleVendorPolicy(), topModels: TOP };
const ASKED = 'Which one?\nAsker-vendor: claude\nAsker-worker: octo/mbp/mbp-worker-9';

function slotOf(n: number, model: string): SlotRecord {
  const slot = `mbp-worker-${String(n)}`;
  return sampleSlot({
    slot,
    agentId: `octo/mbp/${slot}`,
    model,
    vendor: model.split('-')[0] ?? '',
    terminal: { name: slot, address: `t${String(n)}` },
  });
}

function decision(body: string, labels: readonly string[] = []): IssueSnapshot {
  return { ...redIssue(7, ['kind:decision', 'stage:decide', ...labels]), body };
}

function gapOf(
  issue: IssueSnapshot,
  slots: readonly SlotRecord[],
  over: { readonly refs?: readonly string[]; readonly states?: readonly string[] } = {},
): DecideGap {
  const { refs, states } = over;
  const board = { issues: [{ ...issue, blockedBy: 0, blocking: 0 }] };
  return decideGapOf(
    refs === undefined ? board : { ...board, claimRefs: new Set(refs) },
    slots.map((slot) => workerOf(slot, POLICY, [], states)),
  );
}

const NONE: DecideGap = { open: 1, unstaffed: 0, issues: [], vendors: {} };

async function claimedBy(
  slots: readonly SlotRecord[],
  issue: IssueSnapshot,
  picks: readonly string[] = [],
  noDecision: readonly string[] = [],
): Promise<readonly string[]> {
  const r = candidateRig({
    state: sampleState({ slots: [...slots] }),
    issues: [issue],
    comments: { 7: picks.map((text, at) => comment(at + 1, '2026-12-18T09:00:00Z', text)) },
  });
  const ports = { ...r.ports, policy: POLICY, noDecision };
  const ticked = await run(claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] }));
  if (ticked.kind !== 'ok') return panic('the claim pass did not end');
  return ticked.value.claimed.map((each) => `${each.slot} ${each.state}`);
}

function pickText(n: number, model: string): string {
  return `PICK option=a vendor=${model.split('-')[0] ?? ''} model=${model} run=octo/mbp/mbp-worker-${String(n)}@20261218T090000Z confidence=high: why`;
}

describe('decisions of the top models in the claim: unit tests generated from this BDD description: Given a team, the families of the top models and an open decision, When the runner looks for a gap, Then it reports a decision that the top-model slots of the team cannot bring to two picks, with the reason of each vendor; When it claims, Then only a slot of a top model that asked no part of the question and holds no pick takes the line (ADTD-01 to ADTD-11)', () => {
  it('[ADTD-01] two top-model slots staff a decision, also of the vendor of the asker (valid)', () => {
    expect(gapOf(decision(ASKED), [slotOf(1, OPUS), slotOf(2, OPUS)])).toStrictEqual(NONE);
  });

  it('[ADTD-02] one top-model slot alone cannot make the quorum (exceptional)', () => {
    expect(gapOf(decision(ASKED), [slotOf(1, OPUS), slotOf(2, LUNA)])).toStrictEqual({
      open: 1,
      unstaffed: 1,
      issues: [7],
      vendors: { claude: { 'too few top-model slots': 1 }, gpt: { 'not a top model': 1 } },
    });
  });

  it('[ADTD-03] a team with no top model, and the asker as the only one, are a gap with their reasons (invalid)', () => {
    expect(gapOf(decision(ASKED), [slotOf(1, LUNA)]).vendors).toStrictEqual({
      gpt: { 'not a top model': 1 },
    });
    expect(gapOf(decision(ASKED), [slotOf(9, OPUS)]).vendors).toStrictEqual({
      claude: { 'worker asked the question': 1 },
    });
  });

  it('[ADTD-04] top-model slots whose line leaves decide out are named so (invalid)', () => {
    const slots = [slotOf(1, OPUS), slotOf(2, OPUS)];
    expect(gapOf(decision(ASKED), slots, { states: ['red'] }).vendors).toStrictEqual({
      claude: { 'no slot lists decide': 1 },
    });
  });

  it('[ADTD-05] an old decision with one pick needs one more slot, and a slot of the vendor of the label is taken as the picker (valid)', () => {
    const old = decision('Asker-vendor: claude', ['picked-by:grok']);
    expect(gapOf(old, [slotOf(1, ASTRA), slotOf(2, OPUS)])).toStrictEqual(NONE);
    const own = decision(ASKED, ['picked-by:claude']);
    expect(gapOf(own, [slotOf(1, OPUS)]).unstaffed).toBe(1);
    expect(gapOf(own, [slotOf(1, OPUS), slotOf(2, OPUS)])).toStrictEqual(NONE);
  });

  it('[ADTD-06] two picks with no result are a gap, and a decision that a run holds is none (exceptional)', () => {
    const stuck = decision(ASKED, ['picked-by:gpt', 'picked-by:grok']);
    const slots = [slotOf(1, OPUS), slotOf(2, OPUS)];
    expect(gapOf(stuck, slots).vendors).toStrictEqual({
      claude: { 'two picks stand, no result': 1 },
    });
    expect(gapOf(stuck, slots, { refs: ['claim/decide-7'] })).toStrictEqual(NONE);
  });

  it('[ADTD-07] an unknown asker names its reason for each top model (invalid)', () => {
    const slots = [slotOf(1, OPUS), slotOf(2, ASTRA)];
    expect(gapOf(decision('no line'), slots).vendors).toStrictEqual({
      claude: { 'asker unknown': 1 },
      gpt: { 'asker unknown': 1 },
    });
  });

  it('[ADTD-08] statesOf gives decide to a top model only, and an excluded family stays out (valid, invalid)', () => {
    expect(statesOf(OPUS, [], TOP)).toStrictEqual(PICK_STATES);
    expect(statesOf(LUNA, [], TOP)).not.toContain('decide');
    expect(statesOf(OPUS, ['opus'], TOP)).not.toContain('decide');
    expect(statesOf('claude-haiku-5-5', ['haiku'])).not.toContain('decide');
    expect(statesOf(LUNA, ['haiku'])).toStrictEqual(PICK_STATES);
  });

  it('[ADTD-09] a slot of the vendor of the asker claims the decision, a slot of another model does not (valid, invalid)', async () => {
    expect(await claimedBy([slotOf(1, LUNA), slotOf(2, OPUS)], decision(ASKED))).toStrictEqual([
      'mbp-worker-2 decide',
    ]);
    expect(await claimedBy([slotOf(1, LUNA)], decision(ASKED))).toStrictEqual([]);
    expect(await claimedBy([slotOf(2, OPUS)], decision(ASKED), [], ['opus'])).toStrictEqual([]);
  });

  it('[ADTD-10] the asker and the worker of the first pick claim nothing, another worker of the family gives the second pick (invalid, valid)', async () => {
    expect(await claimedBy([slotOf(9, OPUS)], decision(ASKED))).toStrictEqual([]);
    const picked = decision(ASKED, ['picked-by:claude']);
    const first = [pickText(1, OPUS)];
    expect(await claimedBy([slotOf(1, OPUS)], picked, first)).toStrictEqual([]);
    expect(await claimedBy([slotOf(1, OPUS), slotOf(2, OPUS)], picked, first)).toStrictEqual([
      'mbp-worker-2 decide',
    ]);
    const both = [...first, pickText(2, OPUS)];
    expect(await claimedBy([slotOf(3, ASTRA)], picked, both)).toStrictEqual([]);
  });

  it('[ADTD-11] an old decision with one pick of a model that is no top model is claimed for its second pick (exceptional)', async () => {
    const old = decision('Asker-vendor: claude', ['picked-by:gpt']);
    expect(await claimedBy([slotOf(2, ASTRA)], old, [pickText(5, LUNA)])).toStrictEqual([
      'mbp-worker-2 decide',
    ]);
  });
});
