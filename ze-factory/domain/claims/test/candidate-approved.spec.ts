import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { APPROVED_HINT } from '@better-effect/tools-pick';
import type { Pick } from '@better-effect/tools-pick';
import { checkLine } from '../src/candidate-check.ts';
import type { CheckInput, LineCheck } from '../src/candidate-check.ts';
import { cheapSkip } from '../src/candidate-order.ts';
import { vendorPolicyOf } from '@better-effect/zf-eligibility';
import type { ModelsPolicy } from '@better-effect/zf-eligibility';
import { ITEM_FAILURE_WINDOW_MS, isoOf } from '@better-effect/zf-model';
import type { Cooldown, PullSnapshot, TrackerComment } from '@better-effect/zf-model';
import { comment } from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  sampleSlot,
  sampleSnapshot,
  sampleState,
} from '@better-effect/zf-testkit';

const AUTHOR = 'octo/mbp/worker-author';
const OTHER = 'octo/mbp/worker-other';
const HEAD = 'c'.repeat(40);
const WINDOW = Object.freeze({ now: SAMPLE_TIME, ms: ITEM_FAILURE_WINDOW_MS });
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

function history(verdict: string): readonly TrackerComment[] {
  return [
    comment(
      1,
      '2026-12-18T09:00:10Z',
      `GREEN READY round=1 worker=${AUTHOR} model=claude-opus-5-5 sha=${HEAD}`,
    ),
    comment(
      2,
      '2026-12-18T09:10:10Z',
      `${verdict}\nstage=code-review reviewer=${OTHER} sha=${HEAD}`,
    ),
  ];
}

function lineOf(hint: string): Pick {
  return {
    number: 7,
    state: 'code-review',
    priority: 'priority:P2',
    pull: 9,
    title: 'item',
    hint,
  };
}

function inputOf(verdict: string, workerID: string, model: string): CheckInput {
  return {
    line: lineOf(APPROVED_HINT),
    snapshot: sampleSnapshot({
      issue: redIssue(7, ['stage:code-review']),
      issueComments: history(verdict),
      pull: pullOf(),
    }),
    worker: { agentId: workerID, model, vendor: model.startsWith('gpt-') ? 'OpenAI' : 'Anthropic' },
    slotRunID: undefined,
    policy: vendorPolicyOf(POLICY, false),
    deferral: undefined,
    blocking: 0,
    now: SAMPLE_TIME,
    repository: SAMPLE_REPOSITORY,
    leaseMs: 1_800_000,
  };
}

async function checked(input: CheckInput): Promise<LineCheck> {
  const result = await checkLine(candidateRig().ports, input)({});
  if (result.kind !== 'ok') return panic(new Error(`checkLine did not return: ${result.kind}`));
  return result.value;
}

describe('candidate of an approved code review: unit tests generated from this BDD description: Given an item in code review whose newest verdict is APPROVED on its head, When checkLine reads the item on fresh data for a worker, Then a reviewer of another vendor passes, so that a run takes the item and the route moves it on; the author and a worker of the vendor of the author are refused as before; a verdict that requests changes is refused for everybody; and Given the cooldown that each end of a run with a waiting hand-off sets, Then cheapSkip skips the approved line until the cooldown ends, so that no slot claims the same waiting item again and again', () => {
  it('[ADCA-99] a reviewer of another vendor passes the fresh check of an item with an approved verdict (valid)', async () => {
    const result = await checked(inputOf('VERDICT: APPROVED', OTHER, 'gpt-6-luna'));
    expect(result.kind).toBe('pass');
  });

  it('[ADCA-100] the author and a worker of the vendor of the author are refused for the approved item (invalid)', async () => {
    const refused = {
      kind: 'skip',
      scope: 'worker',
      code: 'not-pickable',
      why: 'not pickable on fresh data',
    };
    expect(await checked(inputOf('VERDICT: APPROVED', AUTHOR, 'claude-opus-5-5'))).toStrictEqual(
      refused,
    );
    expect(
      await checked(inputOf('VERDICT: APPROVED', 'octo/mbp/worker-third', 'claude-sonnet-5-5')),
    ).toStrictEqual(refused);
  });

  it('[ADCA-101] a verdict that requests changes is refused for a reviewer of another vendor (invalid)', async () => {
    const result = await checked(inputOf('VERDICT: CHANGES_REQUESTED', OTHER, 'gpt-6-luna'));
    expect(result).toStrictEqual({
      kind: 'skip',
      scope: 'worker',
      code: 'not-pickable',
      why: 'not pickable on fresh data',
    });
  });

  it('[ADCA-102] an approved line is skipped while the cooldown of its waiting end runs, and is free after it (valid, exceptional)', () => {
    const running: Cooldown = {
      issue: 7,
      until: isoOf(SAMPLE_TIME + 1_800_000),
      why: 'handed-off',
      failures: 0,
    };
    const ended: Cooldown = { ...running, until: isoOf(SAMPLE_TIME - 1000) };
    const slot = sampleSlot();
    const skipped = cheapSkip(
      lineOf(APPROVED_HINT),
      slot,
      sampleState({ cooldowns: [running], slots: [slot] }),
      new Set(),
      WINDOW,
    );
    expect(skipped?.code).toBe('cooldown');
    expect(
      cheapSkip(
        lineOf(APPROVED_HINT),
        slot,
        sampleState({ cooldowns: [ended], slots: [slot] }),
        new Set(),
        WINDOW,
      ),
    ).toBeUndefined();
  });
});
