import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { itemMarkers } from '../src/eligibility.ts';
import { mayWork, policyOf, vendorPolicyOf } from '../src/index.ts';
import type { EligibilityComment, EligibilitySnapshot, VendorPolicy } from '../src/index.ts';

const POLICY_TEXT = [
  '- The review model: `gpt-6-luna`.',
  '- Find the vendor by the start of the model id: `gpt-` is OpenAI, `claude-` is Anthropic, `grok-` is xAI.',
  '- Top model for decisions: `opus`.',
  '- Top model for decisions: `astra`.',
].join('\n');
const ASTRA = 'gpt-6.3-astra';
const LUNA = 'gpt-6-luna';
const AT = '2026-12-25T09:00:00Z';

function policy(): VendorPolicy {
  const read = policyOf(POLICY_TEXT);
  return read.kind === 'ok'
    ? vendorPolicyOf(read.value, false, 'top-models')
    : panic(new Error('no policy'));
}

function row(id: number, createdAt: string, body: string): EligibilityComment {
  return { id, createdAt, body };
}

function pickText(n: number, model: string, vendor: string): string {
  return `PICK option=a vendor=${vendor} model=${model} run=octo/mbp/w-${String(n)}@20261225T090000Z confidence=high: why`;
}

function snap(body: string, issueComments: readonly EligibilityComment[]): EligibilitySnapshot {
  return { labels: [], body, headSha: undefined, issueComments, pullComments: [], reviews: [] };
}

describe('the eligibility orders picks and item markers from old to new', () => {
  it('[OFE-01] a pick with a date that cannot be read is the first pick, so two picks stand', () => {
    const rules = policy();
    const vendor = rules.vendorOf(ASTRA) ?? panic(new Error('no vendor'));
    const found = mayWork(
      snap('Asker-vendor: Anthropic\nAsker-worker: octo/mbp/w-1', [
        row(1, AT, pickText(2, ASTRA, vendor)),
        row(2, 'broken', pickText(7, LUNA, vendor)),
      ]),
      { agentId: 'octo/mbp/w-3', model: ASTRA, vendor },
      'decide',
      rules,
    );
    expect(found).toStrictEqual({ kind: 'no', code: 'not-pickable', why: 'two picks stand' });
  });

  it('[OFE-02] [regression] item markers count a date that cannot be read as the oldest, and two of them order by id', () => {
    const found = itemMarkers(
      snap('', [row(1, AT, 'RED READY'), row(8, 'broken', 'PLAN READY'), row(3, '', 'VERIFIED')]),
    );
    expect(found.map((marker) => marker.id)).toStrictEqual([3, 8, 1]);
  });
});
