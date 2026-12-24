import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { checkLine } from '../src/candidate-check.ts';
import type { CheckInput, LineCheck } from '../src/candidate-check.ts';
import { vendorPolicyOf } from '@better-effect/zf-eligibility';
import type { ModelsPolicy } from '@better-effect/zf-eligibility';
import type { PullSnapshot, TrackerComment, WorkState } from '@better-effect/zf-model';
import { comment } from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import { SAMPLE_REPOSITORY, SAMPLE_TIME, sampleSnapshot } from '@better-effect/zf-testkit';

const FIRST = 'octo/mbp/worker-first';
const SECOND = 'octo/mbp/worker-second';
const THIRD = 'octo/mbp/worker-third';
const OPUS = 'claude-opus-5-5';
const SONNET = 'claude-sonnet-5-5';
const HEAD = 'c'.repeat(40);
const POLICY: ModelsPolicy = {
  vendors: [
    { prefix: 'claude-', vendor: 'Anthropic' },
    { prefix: 'gpt-', vendor: 'OpenAI' },
  ],
  reviewModel: 'gpt-6-luna',
  unusedVendors: [],
  listedIDs: [],
  sameVendorReviewers: [],
  planReviews: [],
};

interface Stage {
  readonly state: WorkState;
  readonly word: string;
  readonly key: string;
}

const STAGES: readonly Stage[] = [
  { state: 'plan-review', word: 'PLAN READY', key: 'planner' },
  { state: 'red-review', word: 'RED READY', key: 'worker' },
  { state: 'code-review', word: 'GREEN READY', key: 'worker' },
];

function ready(stage: Stage, round: number, who: string, at: number): TrackerComment {
  const second = String(10 + at).padStart(2, '0');
  return comment(
    at,
    `2026-12-18T09:00:${second}Z`,
    `${stage.word} round=${String(round)} ${stage.key}=${who} model=${round === 1 ? OPUS : SONNET} sha=${HEAD}`,
  );
}

function pullOf(): PullSnapshot {
  return {
    number: 9,
    title: 'item',
    url: 'https://github.com/octo/repo/pull/9',
    body: 'Closes #7',
    draft: false,
    state: 'open',
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: 'issue-7',
    headSha: HEAD,
    headRepository: SAMPLE_REPOSITORY,
    trusted: true,
    checks: [],
    reviews: [],
    reviewComments: [],
  };
}

function inputOf(
  stage: Stage,
  workerID: string,
  anyReviewer: boolean,
  sameVendorReviewers: readonly string[] = [],
): CheckInput {
  const snapshot = sampleSnapshot({
    issue: redIssue(7, [`stage:${stage.state}`]),
    issueComments: [ready(stage, 1, FIRST, 1), ready(stage, 2, SECOND, 2)],
    ...(stage.state === 'code-review' ? { pull: pullOf() } : {}),
  });
  return {
    line: {
      number: 7,
      state: stage.state,
      priority: 'priority:P2',
      pull: stage.state === 'code-review' ? 9 : undefined,
      title: 'item',
      hint: '',
    },
    snapshot,
    worker: { agentId: workerID, model: OPUS, vendor: 'Anthropic' },
    slotRunID: undefined,
    policy: vendorPolicyOf({ ...POLICY, sameVendorReviewers }, anyReviewer),
    deferral: undefined,
    blocking: 0,
    now: SAMPLE_TIME,
    repository: SAMPLE_REPOSITORY,
    leaseMs: 1_800_000,
  };
}

async function checked(
  stage: Stage,
  workerID: string,
  anyReviewer: boolean,
  sameVendorReviewers: readonly string[] = [],
): Promise<LineCheck> {
  const input = inputOf(stage, workerID, anyReviewer, sameVendorReviewers);
  const result = await checkLine(candidateRig().ports, input)({});
  if (result.kind !== 'ok') return panic(new Error(`checkLine did not return: ${result.kind}`));
  return result.value;
}

describe('any-reviewer at the claims level: unit tests generated from this BDD description: Given an item whose plan, red tests or code was written by one worker in round 1 and by another worker of the same vendor in round 2, and a policy that allows unknown authors as --any-reviewer does, When checkLine reads the review state for the first author, the second author and a third worker of the same vendor, Then the author of round 1 is skipped as a contributor, the author of round 2 is skipped as the author of its own work, the third worker passes, and without the waiver the same vendor is skipped', () => {
  for (const [index, stage] of STAGES.entries()) {
    const number = 50 + index * 3;
    it(`[ADCA-${String(number)}] ${stage.state}: the author of round 1 is refused when another worker of the same vendor wrote round 2 (invalid)`, async () => {
      expect(await checked(stage, FIRST, true)).toStrictEqual({
        kind: 'skip',
        scope: 'worker',
        code: 'not-pickable',
        why: 'contributor',
      });
    });

    it(`[ADCA-${String(number + 1)}] ${stage.state}: the author of round 2 is refused as the author of its own work (invalid)`, async () => {
      expect(await checked(stage, SECOND, true)).toStrictEqual({
        kind: 'skip',
        scope: 'worker',
        code: 'not-pickable',
        why: 'not pickable on fresh data',
      });
    });

    it(`[ADCA-${String(number + 2)}] ${stage.state}: a third worker of the same vendor that wrote nothing passes (valid)`, async () => {
      expect((await checked(stage, THIRD, true)).kind).toBe('pass');
    });
  }

  it('[ADCA-59] without the waiver a worker of the vendor of the author is skipped in each review state (invalid)', async () => {
    const kinds = await Promise.all(STAGES.map(async (stage) => checked(stage, THIRD, false)));
    expect(kinds).toStrictEqual(
      STAGES.map(() => ({
        kind: 'skip',
        scope: 'worker',
        code: 'not-pickable',
        why: 'not pickable on fresh data',
      })),
    );
  });
});

function levelOf(check: LineCheck): string {
  return check.kind === 'pass' ? String(check.independence) : check.kind;
}

describe('same-vendor reviewer at the claims level: unit tests generated from this BDD description: Given an item whose plan, red tests or code was written by one worker in round 1 and by another worker of the same vendor in round 2, and a models policy whose same-vendor reviewer line names that vendor, When checkLine reads the review state with no flag for any reviewer, Then a third worker of the vendor passes with the level same-vendor and not the level waived, each author is still skipped, a policy that names another vendor skips the third worker as before, and the flag for any reviewer keeps the level same-vendor where the policy gives it and waived where it does not', () => {
  it('[ADCA-109] [regression] a third worker of a vendor that the policy names passes each review state with the level same-vendor (valid)', async () => {
    const levels = await Promise.all(
      STAGES.map(async (stage) => levelOf(await checked(stage, THIRD, false, ['Anthropic']))),
    );
    expect(levels).toStrictEqual(['same-vendor', 'same-vendor', 'same-vendor']);
  });

  it('[ADCA-110] the author of round 1 and the author of round 2 are skipped in each review state, also when the policy names their vendor (invalid)', async () => {
    for (const author of [FIRST, SECOND]) {
      const kinds = await Promise.all(
        STAGES.map(async (stage) => (await checked(stage, author, false, ['Anthropic'])).kind),
      );
      expect(kinds).toStrictEqual(['skip', 'skip', 'skip']);
    }
  });

  it('[ADCA-111] a policy that names another vendor skips the third worker as before (invalid)', async () => {
    const kinds = await Promise.all(
      STAGES.map(async (stage) => checked(stage, THIRD, false, ['OpenAI'])),
    );
    expect(kinds).toStrictEqual(
      STAGES.map(() => ({
        kind: 'skip',
        scope: 'worker',
        code: 'not-pickable',
        why: 'not pickable on fresh data',
      })),
    );
  });

  it('[ADCA-112] with the flag for any reviewer the level is same-vendor where the policy names the vendor and waived where it does not (valid)', async () => {
    const named = await Promise.all(
      STAGES.map(async (stage) => levelOf(await checked(stage, THIRD, true, ['Anthropic']))),
    );
    expect(named).toStrictEqual(['same-vendor', 'same-vendor', 'same-vendor']);
    const plain = await Promise.all(
      STAGES.map(async (stage) => levelOf(await checked(stage, THIRD, true))),
    );
    expect(plain).toStrictEqual(['waived', 'waived', 'waived']);
  });
});
