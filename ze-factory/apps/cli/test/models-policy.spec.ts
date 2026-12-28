import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run } from '@better-effect/kernel';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CheckFailed } from '@better-effect/zf-model';
import {
  mayChoose,
  offerOf,
  offeredModel,
  policyOf,
  repositoryOf,
  vendorPolicyOf,
} from '@better-effect/zf-eligibility';
import type { ModelsPolicy } from '@better-effect/zf-eligibility';
import { claudeHarness } from '@better-effect/zf-harness-claude';
import { opencodeHarness } from '@better-effect/zf-harness-opencode';
import { probeHost } from '@better-effect/zf-harness-contract/testkit';
import { POLICY_TEXT } from './support/check-world.ts';

const STRIP = opencodeHarness(probeHost()).models.normalize;
const KEEP = (model: string): string => model;

function policy(): ModelsPolicy {
  const result = policyOf(POLICY_TEXT);
  if (result.kind !== 'ok') return unreachable(`expected a policy, got ${result.kind}`);
  return result.value;
}

describe('models-policy: unit tests generated from this BDD description: Given the text of models.md and repository.md, When the policy is read and a model is checked, Then the vendors, the review model and the refusals follow the text, and a missing line is a CheckFailed', () => {
  it('[AD-POL-01] the real models.md gives five vendors, the review model gpt-6-luna, the unused Gemini and the three backticked model ids (valid)', () => {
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
      listedIDs: ['claude-opus-5-5', 'claude-sonnet-5-5', 'gpt-6-luna'],
      sameVendorReviewers: ['Anthropic'],
      planReviews: [{ author: 'OpenAI', reviewer: 'Anthropic' }],
    });
  });

  it('[AD-POL-20] a line for each top model reaches the vendor policy only with the quorum top-models (valid, invalid)', () => {
    const text = `${POLICY_TEXT}\n- Top model for decisions: \`opus\`.\n- Top model for decisions: \`astra\`.\n`;
    const read = policyOf(text);
    if (read.kind !== 'ok') return unreachable(`expected a policy, got ${read.kind}`);
    expect(read.value.topModels).toStrictEqual(['opus', 'astra']);
    expect(vendorPolicyOf(read.value, false, 'top-models').topModels).toStrictEqual([
      'opus',
      'astra',
    ]);
    expect(vendorPolicyOf(read.value)).not.toHaveProperty('topModels');
    expect(vendorPolicyOf(policy(), false, 'top-models')).not.toHaveProperty('topModels');
  });

  it('[AD-POL-02] gpt-6-luna, claude-sonnet-5-5, grok-4.7 and opencode-go/deepseek-v4.1-flash are offered with their vendor (valid)', () => {
    const known = policy();
    expect(mayChoose(KEEP, 'gpt-6-luna', known)).toStrictEqual({ ok: true, vendor: 'OpenAI' });
    expect(mayChoose(KEEP, 'claude-sonnet-5-5', known)).toStrictEqual({
      ok: true,
      vendor: 'Anthropic',
    });
    expect(mayChoose(KEEP, 'grok-4.7', known)).toStrictEqual({ ok: true, vendor: 'xAI' });
    expect(mayChoose(STRIP, 'opencode-go/deepseek-v4.1-flash', known)).toStrictEqual({
      ok: true,
      vendor: 'DeepSeek',
    });
  });

  it('[AD-POL-03] gemini-3-pro is refused with "the team uses no Gemini" (invalid)', () => {
    expect(mayChoose(STRIP, 'opencode/gemini-3-pro', policy())).toStrictEqual({
      ok: false,
      why: 'the team uses no Gemini',
    });
    expect(mayChoose(KEEP, 'gemini-3-pro', policy())).toStrictEqual({
      ok: false,
      why: 'the team uses no Gemini',
    });
  });

  it('[AD-POL-04] mistral-large is refused with "unknown vendor" (invalid)', () => {
    expect(mayChoose(STRIP, 'mistral-large', policy())).toStrictEqual({
      ok: false,
      why: 'unknown vendor: `mistral-large`',
    });
  });

  it('[AD-POL-05] every GPT model that a harness lists may be chosen, the review model and each other one (valid)', () => {
    expect(mayChoose(KEEP, 'gpt-6-luna', policy())).toStrictEqual({ ok: true, vendor: 'OpenAI' });
    expect(mayChoose(KEEP, 'gpt-6-sol', policy())).toStrictEqual({ ok: true, vendor: 'OpenAI' });
    expect(mayChoose(KEEP, 'gpt-6.3-astra', policy())).toStrictEqual({
      ok: true,
      vendor: 'OpenAI',
    });
  });

  it('[AD-POL-06] glm-5 is offered with the vendor that models.md names, as the pick tool reads the same line (valid)', () => {
    expect(mayChoose(STRIP, 'glm-5', policy())).toStrictEqual({ ok: true, vendor: 'Z.ai' });
  });

  it('[AD-POL-07] opencode/flint-v1.1-free is refused as an unknown vendor (invalid)', () => {
    expect(mayChoose(STRIP, 'opencode/flint-v1.1-free', policy())).toStrictEqual({
      ok: false,
      why: 'unknown vendor: `opencode/flint-v1.1-free`',
    });
    expect(STRIP('opencode/flint-v1.1-free')).toBe('flint-v1.1-free');
    expect(STRIP('plain')).toBe('plain');
    expect(KEEP('a/b')).toBe('a/b');
  });

  it('[AD-POL-08] the offer keeps the order of the harness and drops a repeat (valid)', () => {
    const offer = offerOf(
      KEEP,
      ['gpt-6-luna', 'gpt-6-sol', 'gpt-6-luna', 'gemini-3-pro'],
      policy(),
    );
    expect(offer.kept).toStrictEqual([
      { model: 'gpt-6-luna', vendor: 'OpenAI' },
      { model: 'gpt-6-sol', vendor: 'OpenAI' },
    ]);
    expect(offer.dropped.map((item) => item.model)).toStrictEqual(['gemini-3-pro']);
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

  it('[AD-POL-12] with any reviewer the vendor rules stay and unknown authors are allowed, so the level waived records the waiver (valid)', () => {
    const vendors = vendorPolicyOf(policy(), true);
    expect(vendors.vendorOf('gpt-6-luna')).toBe('OpenAI');
    expect(vendors.vendorOf('mistral-large')).toBeUndefined();
    expect(vendors.sameVendorReviewers).toStrictEqual(['Anthropic']);
    expect(vendors.planReviewerOf('OpenAI')).toBe('Anthropic');
    expect(vendorPolicyOf(policy(), false).planReviewerOf('OpenAI')).toBe('Anthropic');
    expect(vendors.unknownAuthorsAllowed).toBe(true);
    expect(vendorPolicyOf(policy(), false).unknownAuthorsAllowed).toBeUndefined();
  });

  it('[AD-POL-13] listedIDs holds the claude ids of the real models.md and the Claude pattern selects the same list as the old claudeModels (valid)', async () => {
    const { listedIDs } = policy();
    const claude = claudeHarness(
      probeHost({ listedModels: (pattern) => listedIDs.filter((id) => pattern.test(id)) }),
    );
    const listed = await run(claude.models.list());
    expect(listed).toStrictEqual({ kind: 'ok', value: ['claude-opus-5-5', 'claude-sonnet-5-5'] });
  });

  it('[AD-POL-14] mayChoose with the identity refuses an opencode model of an unknown vendor while the opencode normalizer accepts it (invalid)', () => {
    expect(mayChoose(KEEP, 'opencode-go/deepseek-v4.1-flash', policy())).toStrictEqual({
      ok: false,
      why: 'unknown vendor: `opencode-go/deepseek-v4.1-flash`',
    });
    expect(mayChoose(STRIP, 'opencode-go/deepseek-v4.1-flash', policy())).toStrictEqual({
      ok: true,
      vendor: 'DeepSeek',
    });
  });

  it('[AD-POL-15] a models.md that lists no claude id gives a policy with the other ids only and an empty Claude list (exceptional)', async () => {
    const result = policyOf(
      '- Find the vendor by the start of the model id: `gpt-` is OpenAI.\n- The review model: `gpt-6-luna`.\n',
    );
    if (result.kind !== 'ok') return unreachable(`expected a policy, got ${result.kind}`);
    const { listedIDs } = result.value;
    expect(listedIDs).toStrictEqual(['gpt-6-luna']);
    const claude = claudeHarness(
      probeHost({ listedModels: (pattern) => listedIDs.filter((id) => pattern.test(id)) }),
    );
    expect(await run(claude.models.list())).toStrictEqual({ kind: 'ok', value: [] });
    return undefined;
  });
  it('[AD-POL-16] the real models.md lists its exact Claude ids and the family words, and the Claude harness lists them all (valid)', async () => {
    const file = path.resolve(
      import.meta.dirname,
      '../../../../ai-sdlc/repository/config/models.md',
    );
    const real = policyOf(readFileSync(file, 'utf8'));
    if (real.kind !== 'ok') return unreachable(`expected a policy, got ${real.kind}`);
    const { listedIDs } = real.value;
    for (const word of [
      'claude-opus-5-6',
      'claude-fable-5-2',
      'opus',
      'sonnet',
      'haiku',
      'fable',
    ]) {
      expect(listedIDs).toContain(word);
    }
    const claude = claudeHarness(
      probeHost({ listedModels: (pattern) => listedIDs.filter((id) => pattern.test(id)) }),
    );
    const claudeIDs = await run(claude.models.list());
    expect(claudeIDs.kind === 'ok' ? claudeIDs.value : []).toStrictEqual(
      listedIDs.filter((id) => id !== 'gpt-6-luna'),
    );
    return undefined;
  });

  it('[AD-POL-17] a family name is offered with the vendor Anthropic and the vendor policy finds the vendor of a family name, of an exact id and of a provider path (valid)', () => {
    const known = policy();
    for (const family of ['opus', 'sonnet', 'haiku', 'fable']) {
      expect(mayChoose(KEEP, family, known)).toStrictEqual({ ok: true, vendor: 'Anthropic' });
      expect(vendorPolicyOf(known).vendorOf(family)).toBe('Anthropic');
    }
    expect(vendorPolicyOf(known).vendorOf('claude-opus-5-5')).toBe('Anthropic');
    expect(vendorPolicyOf(known).vendorOf('anthropic/opus')).toBe('Anthropic');
    const offer = offerOf(KEEP, ['opus', 'gpt-6-luna', 'gpt-6-sol'], known);
    expect(offer.kept.map((item) => item.model)).toStrictEqual(['opus', 'gpt-6-luna', 'gpt-6-sol']);
  });

  it('[AD-POL-18] an unknown family word and a family word with a wrong case have no vendor (invalid)', () => {
    const known = policy();
    for (const word of ['mystery', 'Opus', 'opus5', 'claud']) {
      expect(vendorPolicyOf(known).vendorOf(word)).toBeUndefined();
      expect(mayChoose(KEEP, word, known).ok).toBe(false);
    }
  });

  it('[AD-POL-19] offeredModel finds a family name for its exact id and an exact id for its family name, and finds nothing for another family (exceptional)', () => {
    const offer = {
      kept: [
        { model: 'opus', vendor: 'Anthropic' },
        { model: 'claude-haiku-5-5', vendor: 'Anthropic' },
        { model: 'gpt-6-luna', vendor: 'OpenAI' },
      ],
      dropped: [],
    };
    expect(offeredModel(offer, 'opus')?.model).toBe('opus');
    expect(offeredModel(offer, 'claude-opus-5-5')?.model).toBe('opus');
    expect(offeredModel(offer, 'haiku')?.model).toBe('claude-haiku-5-5');
    expect(offeredModel(offer, 'sonnet')).toBeUndefined();
    expect(offeredModel(offer, 'claude-haiku-4-5')).toBeUndefined();
    expect(offeredModel(offer, 'gpt-6-luna')?.vendor).toBe('OpenAI');
  });
});
