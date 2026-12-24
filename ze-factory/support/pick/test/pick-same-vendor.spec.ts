import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { pick } from '../src/pick.ts';
import { choose, reviewsOwnVendor, sameVendorReviewersOf, vendorRulesOf } from '../src/index.ts';
import type { Board, Comment, Details, Issue, PullRequest, Sources, Worker } from '../src/index.ts';
import { valueOf } from './support/results.ts';

const NOW = Date.parse('2026-12-12T20:00:00Z');
const PAST = '2026-12-12T19:00:00.000Z';
const MODELS_TEXT = [
  '- Find the vendor by the start of the model id: `gpt-` is OpenAI, `claude-` is Anthropic.',
  '- Same-vendor reviewer: Anthropic. An Anthropic model may review work by an Anthropic model.',
].join('\n');
const RULES = vendorRulesOf(MODELS_TEXT);
const OPUS = 'claude-opus-5-5';
const REVIEWER: Worker = {
  id: 'worker-1',
  model: OPUS,
  vendor: 'Anthropic',
  states: ['plan-review', 'red-review', 'code-review', 'merge'],
  vendorRules: RULES,
};
const LISTED: Worker = { ...REVIEWER, sameVendorReviewers: ['Anthropic'] };
const STAGES: readonly (readonly [string, string, string])[] = [
  ['plan-review', 'PLAN READY', 'planner'],
  ['red-review', 'RED READY', 'worker'],
  ['code-review', 'GREEN READY', 'worker'],
];

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

function issueOf(stage: string): Issue {
  return {
    number: 1,
    title: 'issue 1',
    labels: [`stage:${stage}`],
    createdAt: '2026-12-01',
    body: '',
    blockedBy: 0,
    blocking: 0,
  };
}

const PULL: PullRequest = {
  number: 30,
  draft: false,
  branch: 'issue-1',
  headSha: 'sha-30',
  body: 'Closes #1',
  trusted: true,
  sameRepository: true,
};

function detailsOf(comments: readonly Comment[]): Details {
  return {
    comments: () => resolved(comments),
    checksDone: () => resolved(true),
    blockers: () => resolved([]),
  };
}

async function listed(stage: string, body: string, worker: Worker): Promise<boolean> {
  const board: Board = {
    issues: [issueOf(stage)],
    pulls: [PULL],
    claimRefs: new Set(),
    now: NOW,
  };
  const comments = [{ createdAt: PAST, body, trusted: true }];
  return valueOf(await runOp(choose(board, worker, detailsOf(comments), 5))).length > 0;
}

function readyBy(word: string, key: string, author: string, model = 'claude-sonnet-5-5'): string {
  return `${word} round=1 ${key}=${author} model=${model} sha=abc`;
}

async function everyStage(author: string, worker: Worker): Promise<readonly boolean[]> {
  return Promise.all(
    STAGES.map(async ([stage, word, key]) => listed(stage, readyBy(word, key, author), worker)),
  );
}

describe('pick same-vendor reviewer: unit tests generated from this BDD description: Given a review line whose newest author marker names a model of the vendor of the worker, and a models file whose same-vendor reviewer line names some vendors, When the pick lists the line for the worker, Then a worker of a named vendor gets the review of the work of another worker of its vendor in plan review, red review and code review, a worker never gets the review of its own work, a worker of a vendor that the line does not name is refused as before, the merge of work of the own vendor stays refused, and the flag for any reviewer keeps its meaning', () => {
  it('[PK-141] [regression] a worker of a vendor that the policy names as a same-vendor reviewer gets the review of another worker of its vendor in each review state (valid)', async () => {
    expect(await everyStage('worker-2', LISTED)).toStrictEqual([true, true, true]);
  });

  it('[PK-142] a worker never gets the review of its own work, also when the policy names its vendor (invalid)', async () => {
    expect(await everyStage('worker-1', LISTED)).toStrictEqual([false, false, false]);
    expect(await everyStage('octo/mbp/worker-1', LISTED)).toStrictEqual([false, false, false]);
  });

  it('[PK-143] a worker of a vendor that the policy does not name is refused the review of work of its vendor, as before (invalid)', async () => {
    const other: Worker = { ...REVIEWER, sameVendorReviewers: ['OpenAI'] };
    const empty: Worker = { ...REVIEWER, sameVendorReviewers: [] };
    expect(await everyStage('worker-2', REVIEWER)).toStrictEqual([false, false, false]);
    expect(await everyStage('worker-2', other)).toStrictEqual([false, false, false]);
    expect(await everyStage('worker-2', empty)).toStrictEqual([false, false, false]);
  });

  it('[PK-144] the flag for any reviewer lists the review with and without the policy line, and work of another vendor is listed in each case (valid)', async () => {
    const body = readyBy('GREEN READY', 'worker', 'worker-2');
    expect(await listed('code-review', body, { ...REVIEWER, sameVendorAllowed: true })).toBe(true);
    expect(await listed('code-review', body, { ...LISTED, sameVendorAllowed: true })).toBe(true);
    const foreign = readyBy('GREEN READY', 'worker', 'worker-2', 'gpt-6-luna');
    expect(await listed('code-review', foreign, REVIEWER)).toBe(true);
    expect(await listed('code-review', foreign, LISTED)).toBe(true);
  });

  it('[PK-145] the merge of work of the own vendor stays refused when the policy names the vendor (invalid)', async () => {
    const body = readyBy('GREEN READY', 'worker', 'worker-2');
    expect(await listed('merge', body, LISTED)).toBe(false);
    const foreign = readyBy('GREEN READY', 'worker', 'worker-2', 'gpt-6-luna');
    expect(await listed('merge', foreign, LISTED)).toBe(true);
  });

  it('[PK-146] sameVendorReviewersOf reads each vendor of the same-vendor reviewer lines once, and reviewsOwnVendor is true only for a named vendor (valid, invalid, exceptional)', () => {
    expect(sameVendorReviewersOf(MODELS_TEXT)).toStrictEqual(['Anthropic']);
    const twice = `${MODELS_TEXT}\n- Same-vendor reviewer: Anthropic.\n- Same-vendor reviewer: Z.ai.`;
    expect(sameVendorReviewersOf(twice)).toStrictEqual(['Anthropic', 'Z.ai']);
    expect(sameVendorReviewersOf('- The team uses no Gemini.')).toStrictEqual([]);
    expect(reviewsOwnVendor(['Anthropic'], 'Anthropic')).toBe(true);
    expect(reviewsOwnVendor(['Anthropic'], 'OpenAI')).toBe(false);
    expect(reviewsOwnVendor([], 'Anthropic')).toBe(false);
    expect(reviewsOwnVendor(undefined, 'Anthropic')).toBe(false);
  });

  it('[PK-147] the pick tool gives its worker the same-vendor reviewers of the models file, so that it lists the review of work of the own vendor (valid, invalid)', async () => {
    const board: Board = {
      issues: [issueOf('plan-review')],
      pulls: [],
      claimRefs: new Set(),
      now: NOW,
    };
    const body = readyBy('PLAN READY', 'planner', 'worker-2');
    const base: Sources = {
      board: () => resolved(board),
      details: () => detailsOf([{ createdAt: PAST, body, trusted: true }]),
      vendorRules: () => RULES,
    };
    const args = ['--worker', 'worker-1', '--model', OPUS, '--states', 'plan-review'];
    const plain = valueOf(await runOp(pick(args, base)));
    expect(plain.lines.some((line) => line.startsWith('#1 '))).toBe(false);
    const named: Sources = {
      ...base,
      sameVendorReviewers: () => sameVendorReviewersOf(MODELS_TEXT),
    };
    const found = valueOf(await runOp(pick(args, named)));
    expect(found.lines.some((line) => line.startsWith('#1 '))).toBe(true);
  });
});
