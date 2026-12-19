import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { CheckFailed } from '../agent-director/src/errors.ts';
import {
  bareModel,
  mayChoose,
  offerOf,
  policyOf,
  repositoryOf,
  vendorPolicyOf,
} from '../agent-director/src/models-policy.ts';
import type { ModelsPolicy } from '../agent-director/src/models-policy.ts';
import { POLICY_TEXT } from './support/agent-director/check-world.ts';

function policy(): ModelsPolicy {
  const result = policyOf(POLICY_TEXT);
  if (result.kind !== 'ok') return unreachable(`expected a policy, got ${result.kind}`);
  return result.value;
}

describe('models-policy: unit tests generated from this BDD description: Given the text of models.md and repository.md, When the policy is read and a model is checked, Then the vendors, the review model and the refusals follow the text, and a missing line is a CheckFailed', () => {
  it('[AD-POL-01] the real models.md gives five vendors, the review model gpt-6-luna, the unused Gemini and two claude ids (valid)', () => {
    expect(policy()).toStrictEqual({
      vendors: [
        { prefix: 'gpt-', vendor: 'OpenAI' },
        { prefix: 'claude-', vendor: 'Anthropic' },
        { prefix: 'grok-', vendor: 'xAI' },
        { prefix: 'deepseek-', vendor: 'DeepSeek' },
        { prefix: 'glm-', vendor: 'Z.ai' },
      ],
      reviewModel: 'gpt-6-luna',
      unusedVendors: ['Gemini'],
      claudeModels: ['claude-opus-5-5', 'claude-sonnet-5-5'],
      sameVendorReviewers: ['Anthropic'],
      planReviews: [{ author: 'OpenAI', reviewer: 'Anthropic' }],
    });
  });

  it('[AD-POL-02] gpt-6-luna, claude-sonnet-5-5, grok-4.7 and opencode-go/deepseek-v4.1-flash are offered with their vendor (valid)', () => {
    const known = policy();
    expect(mayChoose('codex', 'gpt-6-luna', known)).toStrictEqual({ ok: true, vendor: 'OpenAI' });
    expect(mayChoose('claude', 'claude-sonnet-5-5', known)).toStrictEqual({
      ok: true,
      vendor: 'Anthropic',
    });
    expect(mayChoose('grok', 'grok-4.7', known)).toStrictEqual({ ok: true, vendor: 'xAI' });
    expect(mayChoose('opencode', 'opencode-go/deepseek-v4.1-flash', known)).toStrictEqual({
      ok: true,
      vendor: 'DeepSeek',
    });
  });

  it('[AD-POL-03] gemini-3-pro is refused with "the team uses no Gemini" (invalid)', () => {
    expect(mayChoose('opencode', 'opencode/gemini-3-pro', policy())).toStrictEqual({
      ok: false,
      why: 'the team uses no Gemini',
    });
    expect(mayChoose('claude', 'gemini-3-pro', policy())).toStrictEqual({
      ok: false,
      why: 'the team uses no Gemini',
    });
  });

  it('[AD-POL-04] mistral-large is refused with "unknown vendor" (invalid)', () => {
    expect(mayChoose('opencode', 'mistral-large', policy())).toStrictEqual({
      ok: false,
      why: 'unknown vendor: `mistral-large`',
    });
  });

  it('[AD-POL-05] gpt-6-sol is refused with "only the review model" (invalid)', () => {
    expect(mayChoose('codex', 'gpt-6-sol', policy())).toStrictEqual({
      ok: false,
      why: 'only the review model `gpt-6-luna` runs as GPT',
    });
  });

  it('[AD-POL-06] glm-5 is refused because the pick tool does not know its vendor (invalid)', () => {
    expect(mayChoose('opencode', 'glm-5', policy())).toStrictEqual({
      ok: false,
      why: 'the pick tool does not know the vendor of `glm-5`',
    });
  });

  it('[AD-POL-07] opencode/flint-v1.1-free is refused as an unknown vendor (invalid)', () => {
    expect(mayChoose('opencode', 'opencode/flint-v1.1-free', policy())).toStrictEqual({
      ok: false,
      why: 'unknown vendor: `opencode/flint-v1.1-free`',
    });
    expect(bareModel('opencode', 'opencode/flint-v1.1-free')).toBe('flint-v1.1-free');
    expect(bareModel('opencode', 'plain')).toBe('plain');
    expect(bareModel('claude', 'a/b')).toBe('a/b');
  });

  it('[AD-POL-08] the offer keeps the order of the harness and drops a repeat (valid)', () => {
    const offer = offerOf(
      'codex',
      ['gpt-6-luna', 'gpt-6-sol', 'gpt-6-luna', 'gemini-3-pro'],
      policy(),
    );
    expect(offer.kept).toStrictEqual([{ model: 'gpt-6-luna', vendor: 'OpenAI' }]);
    expect(offer.dropped.map((item) => item.model)).toStrictEqual(['gpt-6-sol', 'gemini-3-pro']);
  });

  it('[AD-POL-09] a models.md with no vendor line or no review model is a CheckFailed (exceptional)', () => {
    for (const text of [
      '',
      '- The review model: `gpt-6-luna`.',
      '- Find the vendor by the start of the model id: none.',
      '- Find the vendor by the start of the model id: `gpt-` is OpenAI.',
    ]) {
      const result = policyOf(text);
      if (result.kind !== 'failure') return unreachable(`expected a failure, got ${result.kind}`);
      expect(result.error).toBeInstanceOf(CheckFailed);
      expect(result.error.check).toBe('models policy');
      expect(result.error.message).toMatch(/^models\.md has no (vendor|review model) line$/u);
    }
    return undefined;
  });

  it('[AD-POL-10] repository.md gives R; a text with no R line is a CheckFailed (valid, invalid)', () => {
    expect(
      repositoryOf('- `R`: `better-effect/effect`. The owner is `better-effect`.'),
    ).toStrictEqual({ kind: 'ok', value: 'better-effect/effect' });
    const missing = repositoryOf('# nothing here');
    if (missing.kind !== 'failure') return unreachable(`expected a failure, got ${missing.kind}`);
    expect(missing.error.message).toBe('repository.md names no R');
    return undefined;
  });

  it('[AD-POL-11] the vendor policy names the vendor of a model, the same-vendor reviewers and the plan reviewer (valid)', () => {
    const vendors = vendorPolicyOf(policy());
    expect(vendors.vendorOf('claude-opus-5-5')).toBe('Anthropic');
    expect(vendors.vendorOf('opencode-go/deepseek-v4.1-flash')).toBe('DeepSeek');
    expect(vendors.vendorOf('mistral-large')).toBeUndefined();
    expect(vendors.sameVendorReviewers).toStrictEqual(['Anthropic']);
    expect(vendors.planReviewerOf('OpenAI')).toBe('Anthropic');
    expect(vendors.planReviewerOf('xAI')).toBeUndefined();
  });

  it('[AD-POL-12] with any reviewer every vendor reviews the same vendor and no plan reviewer vendor is named (valid)', () => {
    const vendors = vendorPolicyOf(policy(), true);
    expect(vendors.vendorOf('gpt-6-luna')).toBe('OpenAI');
    expect(vendors.vendorOf('mistral-large')).toBeUndefined();
    expect(vendors.sameVendorReviewers).toStrictEqual([
      'OpenAI',
      'Anthropic',
      'xAI',
      'DeepSeek',
      'Z.ai',
    ]);
    expect(vendors.planReviewerOf('OpenAI')).toBeUndefined();
    expect(vendorPolicyOf(policy(), false).planReviewerOf('OpenAI')).toBe('Anthropic');
  });
});
