import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { choose } from '@better-effect/tools-pick';
import type { Board, Details, Worker } from '@better-effect/tools-pick';
import type { VendorPolicy } from '@better-effect/zf-model';
import { mayWork } from '../src/eligibility.ts';
import type { EligibilitySnapshot, ReviewStage } from '../src/eligibility.ts';
import { vendorPolicyOf } from '../src/models-policy.ts';
import type { ModelsPolicy } from '../src/models-policy.ts';

const NOW = Date.parse('2026-12-18T10:00:00Z');
const AT = '2026-12-18T09:00:00.000Z';
const HEAD = 'c'.repeat(40);
const OPUS = 'claude-opus-5-5';
const SONNET = 'claude-sonnet-5-5';
const GPT = 'gpt-6-luna';
const ME = 'octo/mbp/worker-me';
const OTHER = 'octo/mbp/worker-other';
const MODELS: ModelsPolicy = {
  vendors: [
    { prefix: 'claude-', vendor: 'Anthropic' },
    { prefix: 'gpt-', vendor: 'OpenAI' },
  ],
  reviewModel: GPT,
  unusedVendors: [],
  listedIDs: [],
  sameVendorReviewers: [],
  planReviews: [],
};
const WORDS: Readonly<Record<ReviewStage, readonly [string, string]>> = Object.freeze({
  'plan-review': ['PLAN READY', 'planner'],
  'red-review': ['RED READY', 'worker'],
  'code-review': ['GREEN READY', 'worker'],
});
const STAGES: readonly ReviewStage[] = ['plan-review', 'red-review', 'code-review'];

interface Case {
  readonly name: string;
  readonly author: string;
  readonly authorModel: string;
  readonly reviewers: readonly string[];
  readonly anyReviewer: boolean;
  readonly answer: string;
}

const CASES: readonly Case[] = [
  {
    name: 'the policy names the vendor and another worker of the vendor wrote the work',
    author: OTHER,
    authorModel: SONNET,
    reviewers: ['Anthropic'],
    anyReviewer: false,
    answer: 'same-vendor',
  },
  {
    name: 'the policy names the vendor and the worker wrote the work',
    author: ME,
    authorModel: OPUS,
    reviewers: ['Anthropic'],
    anyReviewer: false,
    answer: 'no',
  },
  {
    name: 'the policy names no vendor',
    author: OTHER,
    authorModel: SONNET,
    reviewers: [],
    anyReviewer: false,
    answer: 'no',
  },
  {
    name: 'the policy names another vendor',
    author: OTHER,
    authorModel: SONNET,
    reviewers: ['OpenAI'],
    anyReviewer: false,
    answer: 'no',
  },
  {
    name: 'the flag for any reviewer is set and the policy names no vendor',
    author: OTHER,
    authorModel: SONNET,
    reviewers: [],
    anyReviewer: true,
    answer: 'waived',
  },
  {
    name: 'the flag for any reviewer is set and the policy names the vendor',
    author: OTHER,
    authorModel: SONNET,
    reviewers: ['Anthropic'],
    anyReviewer: true,
    answer: 'same-vendor',
  },
  {
    name: 'the flag for any reviewer is set and the worker wrote the work',
    author: ME,
    authorModel: OPUS,
    reviewers: ['Anthropic'],
    anyReviewer: true,
    answer: 'no',
  },
  {
    name: 'a model of another vendor wrote the work and the policy names no vendor',
    author: OTHER,
    authorModel: GPT,
    reviewers: [],
    anyReviewer: false,
    answer: 'cross-vendor',
  },
  {
    name: 'a model of another vendor wrote the work and the policy names the vendor',
    author: OTHER,
    authorModel: GPT,
    reviewers: ['Anthropic'],
    anyReviewer: false,
    answer: 'cross-vendor',
  },
];

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

function bodyOf(stage: ReviewStage, each: Case): string {
  const [word, key] = WORDS[stage];
  return `${word} round=1 ${key}=${each.author} model=${each.authorModel} sha=${HEAD}`;
}

function policyOf(each: Case): VendorPolicy {
  return vendorPolicyOf({ ...MODELS, sameVendorReviewers: each.reviewers }, each.anyReviewer);
}

async function listStage(stage: ReviewStage, each: Case): Promise<boolean> {
  const policy = policyOf(each);
  const worker: Worker = {
    id: ME,
    model: OPUS,
    vendor: 'Anthropic',
    states: [stage],
    sameVendorAllowed: policy.unknownAuthorsAllowed === true,
    sameVendorReviewers: policy.sameVendorReviewers,
    vendorRules: policy.vendors ?? [],
  };
  const board: Board = {
    issues: [
      {
        number: 1,
        title: 'issue 1',
        labels: [`stage:${stage}`],
        createdAt: '2026-12-01',
        body: '',
        blockedBy: 0,
        blocking: 0,
      },
    ],
    pulls: [
      {
        number: 30,
        draft: false,
        branch: 'issue-1',
        headSha: HEAD,
        body: 'Closes #1',
        trusted: true,
        sameRepository: true,
      },
    ],
    claimRefs: new Set(),
    now: NOW,
  };
  const details: Details = {
    comments: () => resolved([{ createdAt: AT, body: bodyOf(stage, each), trusted: true }]),
    checksDone: () => resolved(true),
    blockers: () => resolved([]),
  };
  const result = await runOp(choose(board, worker, details, 5));
  return result.kind === 'ok' && result.value.length > 0;
}

function walkStage(stage: ReviewStage, each: Case): string {
  const snapshot: EligibilitySnapshot = {
    labels: [],
    body: '',
    headSha: HEAD,
    issueComments: [{ id: 1, createdAt: AT, body: bodyOf(stage, each) }],
    pullComments: [],
    reviews: [],
  };
  const me = { agentId: ME, model: OPUS, vendor: 'Anthropic' };
  const answer = mayWork(snapshot, me, stage, policyOf(each));
  return answer.kind === 'yes' ? String(answer.independence) : answer.kind;
}

describe('the list stage and the walk stage of a review: unit tests generated from this BDD description: Given one table of review cases with an author, an author model, the same-vendor reviewers of the models policy and the flag for any reviewer, When the list stage of the pick and the walk stage of the eligibility answer each case in plan review, red review and code review, Then the list stage lists the line exactly when the walk stage allows the worker, and the walk stage gives the level same-vendor under the policy and waived only under the flag', () => {
  for (const [index, each] of CASES.entries()) {
    const sort = each.answer === 'no' ? 'invalid' : 'valid';
    it(`[ADEL-${String(70 + index)}] ${each.name}: both stages give the same answer in each review state, and the answer is ${each.answer} (${sort})`, async () => {
      for (const stage of STAGES) {
        const walked = walkStage(stage, each);
        expect(walked).toBe(each.answer);
        expect(await listStage(stage, each)).toBe(walked !== 'no');
      }
    });
  }
});
