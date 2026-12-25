import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { mayWork, policyOf, vendorPolicyOf } from '../src/index.ts';
import type { EligibilitySnapshot, SlotWorker, VendorPolicy } from '../src/index.ts';

const MODELS = [
  '- The review model: `gpt-6-luna`.',
  '- Find the vendor by the start of the model id: `gpt-` is OpenAI, `claude-` is Anthropic, `grok-` is xAI.',
].join('\n');
const TOP_LINES = ['opus', 'fable', 'astra']
  .map((name) => `- Top model for decisions: \`${name}\`.`)
  .join('\n');
const OPUS = 'claude-opus-5-6';
const ASTRA = 'gpt-6.3-astra';
const LUNA = 'gpt-6-luna';
const ASKED = 'Asker-vendor: Anthropic\nAsker-worker: octo/mbp/w-1';

function policy(text: string, quorum?: 'vendors' | 'top-models'): VendorPolicy {
  const read = policyOf(text);
  return read.kind === 'ok' ? vendorPolicyOf(read.value, false, quorum) : panic('no policy');
}

const TOP = policy(`${MODELS}\n${TOP_LINES}`, 'top-models');

function worker(n: number, model: string): SlotWorker {
  const vendor = TOP.vendorOf(model) ?? model;
  return { agentId: `octo/mbp/w-${String(n)}`, model, vendor };
}

function pickText(n: number, model: string): string {
  return `PICK option=a vendor=${TOP.vendorOf(model) ?? ''} model=${model} run=octo/mbp/w-${String(n)}@20261225T090000Z confidence=high: why`;
}

function snap(
  body: string,
  picks: readonly string[] = [],
  labels: readonly string[] = [],
): EligibilitySnapshot {
  return {
    labels,
    body,
    headSha: undefined,
    issueComments: picks.map((text, at) => ({
      id: at + 1,
      createdAt: '2026-12-25T09:00:00Z',
      body: text,
    })),
    pullComments: [],
    reviews: [],
  };
}

function told(s: EligibilitySnapshot, who: SlotWorker, rules: VendorPolicy = TOP): string {
  const found = mayWork(s, who, 'decide', rules);
  if (found.kind === 'yes') return 'yes';
  return found.kind === 'no' ? `${found.code}: ${found.why}` : found.why;
}

describe('eligibility of a decision by the top models: unit tests generated from this BDD description: Given the policy of the setup file with the lines of the top models and the quorum top-models, When a worker asks for a decision, Then a top model may pick also for an asker of its vendor, and each refusal has its code; When the quorum is vendors, or the setup file names no top model, Then the vendor rule of before decides (EDT-01 to EDT-06)', () => {
  it('[EDT-01] a top model of the asker vendor may pick, with the label of its vendor too (valid)', () => {
    expect(told(snap(ASKED, [], ['picked-by:Anthropic']), worker(2, OPUS))).toBe('yes');
    expect(told(snap(ASKED), worker(2, ASTRA))).toBe('yes');
  });

  it('[EDT-02] each refusal gives its code and its text (invalid)', () => {
    expect(told(snap(ASKED), worker(2, LUNA))).toBe('vendor-rule: not a top model');
    expect(told(snap(ASKED), worker(1, OPUS))).toBe('not-pickable: worker asked the question');
    expect(told(snap(''), worker(2, OPUS))).toBe('unknown: asker unknown');
    expect(told(snap('Asker-vendor: Anthropic'), worker(2, OPUS))).toBe(
      'vendor-rule: asker vendor, asker worker unknown',
    );
    expect(told(snap(ASKED, [pickText(2, OPUS)]), worker(2, OPUS))).toBe(
      'not-pickable: worker picked already',
    );
  });

  it('[EDT-03] an old decision with one pick of another model gets its second pick, and then no third (valid)', () => {
    const body = 'Asker-vendor: Anthropic';
    const one = snap(body, [pickText(7, LUNA)], ['picked-by:OpenAI']);
    expect(told(one, worker(2, ASTRA))).toBe('yes');
    const two = snap(body, [pickText(7, LUNA), pickText(2, ASTRA)], ['picked-by:OpenAI']);
    expect(told(two, worker(3, ASTRA))).toBe('not-pickable: two picks stand');
  });

  it('[EDT-04] at the same second the comment with the lower id is the older pick (exceptional)', () => {
    const s = snap('Asker-vendor: Anthropic', [pickText(7, LUNA), pickText(8, LUNA)]);
    const turned = { ...s, issueComments: s.issueComments.toReversed() };
    expect(told(turned, worker(8, ASTRA))).toBe('not-pickable: worker picked already');
    expect(told(turned, worker(9, ASTRA))).toBe('yes');
  });

  it('[EDT-05] with the quorum vendors, or by default, the vendor rule decides also when the setup file names top models (valid)', () => {
    for (const rules of [
      policy(`${MODELS}\n${TOP_LINES}`),
      policy(`${MODELS}\n${TOP_LINES}`, 'vendors'),
    ]) {
      expect(rules).not.toHaveProperty('topModels');
      expect(told(snap(ASKED), worker(2, OPUS), rules)).toBe('vendor-rule: asker vendor');
      expect(told(snap(ASKED), worker(2, LUNA), rules)).toBe('yes');
      expect(told(snap(ASKED, [], ['picked-by:OpenAI']), worker(2, ASTRA), rules)).toBe(
        'vendor-rule: vendor represented',
      );
    }
  });

  it('[EDT-06] with the quorum top-models and a setup file of before, the vendor rule still decides (exceptional)', () => {
    const rules = policy(MODELS, 'top-models');
    expect(rules).not.toHaveProperty('topModels');
    expect(told(snap(ASKED), worker(2, OPUS), rules)).toBe('vendor-rule: asker vendor');
    expect(told(snap(ASKED), worker(2, LUNA), rules)).toBe('yes');
  });
});
