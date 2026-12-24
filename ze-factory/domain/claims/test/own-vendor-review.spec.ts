import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { vendorPolicyOf } from '@better-effect/zf-eligibility';
import type { ModelsPolicy } from '@better-effect/zf-eligibility';
import { SAMPLE_REPOSITORY, SAMPLE_TIME, sampleSnapshot } from '@better-effect/zf-testkit';
import { checkLine } from '../src/candidate-check.ts';
import type { LineCheck } from '../src/candidate-check.ts';
import { comment } from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';

const AUTHOR = 'octo/mbp/worker-author';
const HEAD = 'c'.repeat(40);

function policyOf(reviewers: readonly string[]): ModelsPolicy {
  return {
    vendors: [
      { prefix: 'claude-', vendor: 'Anthropic' },
      { prefix: 'gpt-', vendor: 'OpenAI' },
    ],
    reviewModel: 'gpt-6-luna',
    unusedVendors: [],
    listedIDs: [],
    sameVendorReviewers: reviewers,
    planReviews: [],
  };
}

async function checked(agentID: string, reviewers: readonly string[]): Promise<LineCheck> {
  const result = await checkLine(candidateRig().ports, {
    line: {
      number: 7,
      state: 'red-review',
      priority: 'priority:P2',
      pull: undefined,
      title: 'item',
      hint: '',
    },
    snapshot: sampleSnapshot({
      issue: redIssue(7, ['stage:red-review']),
      issueComments: [
        comment(
          1,
          '2026-12-18T09:00:11Z',
          `RED READY round=1 worker=${AUTHOR} model=claude-sonnet-5-6 sha=${HEAD}`,
        ),
      ],
    }),
    worker: { agentId: agentID, model: 'claude-opus-5-6', vendor: 'Anthropic' },
    slotRunID: undefined,
    policy: vendorPolicyOf(policyOf(reviewers)),
    deferral: undefined,
    blocking: 0,
    now: SAMPLE_TIME,
    repository: SAMPLE_REPOSITORY,
    leaseMs: 1_800_000,
  })({});
  if (result.kind !== 'ok') return panic(new Error(`checkLine did not return: ${result.kind}`));
  return result.value;
}

describe('own vendor review at the claims level: unit tests generated from this BDD description: Given red tests that a Claude worker wrote and a runner that started with no waiver, When checkLine reads the review for another Claude worker, Then the worker passes with the level same-vendor when the models file names its vendor, it is skipped when the file does not, and the author is skipped in each case', () => {
  it('[ADCA-105] another worker of a named vendor passes with the level same-vendor (valid)', async () => {
    expect(await checked('octo/mbp/worker-other', ['Anthropic'])).toMatchObject({
      kind: 'pass',
      independence: 'same-vendor',
    });
  });

  it('[ADCA-106] another worker of a vendor that is not named is skipped (invalid)', async () => {
    expect((await checked('octo/mbp/worker-other', ['OpenAI'])).kind).toBe('skip');
  });

  it('[ADCA-107] the author of the tests is skipped under the line of its vendor (exceptional)', async () => {
    expect((await checked(AUTHOR, ['Anthropic'])).kind).toBe('skip');
  });
});
