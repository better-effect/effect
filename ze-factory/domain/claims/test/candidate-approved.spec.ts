import { describe, expect, it } from '@rstest/core';
import { map } from '@better-effect/core';
import { panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { APPROVED_HINT, UNMOVED_HINT } from '@better-effect/tools-pick';
import type { Pick } from '@better-effect/tools-pick';
import { checkLine, NO_CHECKS_WHY } from '../src/candidate-check.ts';
import type { CheckInput, LineCheck } from '../src/candidate-check.ts';
import { claimForFreeSlots } from '../src/candidates.ts';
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
    checks: [{ name: 'CI', status: 'success', link: '', runId: null }],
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

describe('candidate of an approved code review: unit tests generated from this BDD description: Given an item in code review, plan review or red review whose newest verdict is APPROVED (in code review on its head; in the two other stages while the label did not move), When checkLine reads the item on fresh data for a worker, Then a reviewer of another vendor passes, so that a run takes the item and the route moves it on; the author and a worker of the vendor of the author are refused as before; a verdict that requests changes is refused for everybody; and Given the cooldown that each end of a run with a waiting hand-off sets, Then cheapSkip skips the approved line until the cooldown ends, so that no slot claims the same waiting item again and again', () => {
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

  it('[ADCA-130] a head with no check yet is refused with the text that names the pending checks, so that nobody reviews with no evidence (invalid)', async () => {
    const input = inputOf('VERDICT: APPROVED', OTHER, 'gpt-6-luna');
    const pull = { ...pullOf(), checks: [] };
    expect(await checked({ ...input, snapshot: { ...input.snapshot, pull } })).toStrictEqual({
      kind: 'skip',
      scope: 'worker',
      code: 'not-pickable',
      why: 'checks pending: the head has no check yet',
    });
  });

  it('[ADCA-131] [regression] a head with a conflict and no check passes, because GitHub starts no check for it and a worker must return the PR (exceptional)', async () => {
    const input = inputOf('VERDICT: APPROVED', OTHER, 'gpt-6-luna');
    const pull = { ...pullOf(), checks: [], mergeState: 'dirty' };
    const result = await checked({ ...input, snapshot: { ...input.snapshot, pull } });
    expect(result.kind).toBe('pass');
  });

  it('[ADCA-132] a head that had no check for longer than the grace of the pick passes, and the pick is asked for the head of the PR (valid, exceptional)', async () => {
    const input = inputOf('VERDICT: APPROVED', OTHER, 'gpt-6-luna');
    const pull = { ...pullOf(), checks: [] };
    const asked: string[] = [];
    const answer = async (isOver: boolean) =>
      checked({
        ...input,
        snapshot: { ...input.snapshot, pull },
        isGraceOver: (sha) => async () => {
          asked.push(sha);
          return Promise.resolve({ kind: 'ok', value: isOver });
        },
      });
    expect((await answer(true)).kind).toBe('pass');
    expect(new Set(asked)).toStrictEqual(new Set([HEAD]));
    expect(await answer(false)).toMatchObject({ kind: 'skip', why: NO_CHECKS_WHY });
  });

  it('[ADCA-133] the walk asks the pick for the grace: an approved item with no check is claimed after it and skipped inside it (valid, invalid)', async () => {
    const walked = async (isOver: boolean) => {
      const pull = { ...pullOf(), checks: [] };
      const r = candidateRig({
        issues: [redIssue(7, ['stage:code-review'])],
        pulls: [pull],
        comments: {
          7: [
            comment(
              1,
              '2026-12-18T09:00:10Z',
              `GREEN READY round=1 worker=${AUTHOR} model=gpt-6-luna sha=${HEAD}`,
            ),
          ],
        },
        boardPulls: [
          {
            number: pull.number,
            draft: false,
            branch: pull.branch,
            headSha: HEAD,
            body: pull.body,
            trusted: true,
            sameRepository: true,
          },
        ],
      });
      const offered = r.ports.source;
      const source: typeof offered = {
        ...offered,
        board: (now) =>
          map(offered.board(now), (read) => {
            let calls = 0;
            const checksDone = (): Op<boolean> => async () => {
              calls += 1;
              return Promise.resolve({ kind: 'ok', value: isOver || calls === 1 });
            };
            return { ...read, details: { ...read.details, checksDone } };
          }),
      };
      await claimForFreeSlots({ ...r.ports, source }, { now: r.clock.now(), exclude: [] })({});
      const skips = r.log.events.filter((event) => event.event === 'line-skipped');
      return {
        claims: r.tracker.commentsOf(7).filter((each) => each.body.startsWith('CLAIM ')).length,
        why: skips.map((event) => event.detail?.['why']),
      };
    };
    expect(await walked(true)).toStrictEqual({ claims: 1, why: [] });
    expect((await walked(false)).why).toContain(NO_CHECKS_WHY);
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

  it('[ADCA-103] plan review and red review with an approved verdict pass the fresh check for a reviewer of another vendor, and are refused for the author and for a worker of the vendor of the author (valid, invalid)', async () => {
    const readyOf = {
      'plan-review': `PLAN READY round=1 planner=${AUTHOR} model=claude-opus-5-5`,
      'red-review': `RED READY round=1 worker=${AUTHOR} model=claude-opus-5-5 sha=${HEAD}`,
    } as const;
    for (const stage of ['plan-review', 'red-review'] as const) {
      const comments = [
        comment(1, '2026-12-18T09:00:10Z', readyOf[stage]),
        comment(
          2,
          '2026-12-18T09:10:10Z',
          `VERDICT: APPROVED\nstage=${stage} reviewer=${OTHER} sha=${HEAD}`,
        ),
      ];
      const base = inputOf('VERDICT: APPROVED', OTHER, 'gpt-6-luna');
      const input = (workerID: string, model: string): CheckInput => ({
        ...base,
        line: { ...lineOf(UNMOVED_HINT), state: stage, pull: undefined },
        snapshot: sampleSnapshot({
          issue: redIssue(7, [`stage:${stage}`]),
          issueComments: comments,
        }),
        worker: {
          agentId: workerID,
          model,
          vendor: model.startsWith('gpt-') ? 'OpenAI' : 'Anthropic',
        },
      });
      expect((await checked(input(OTHER, 'gpt-6-luna'))).kind).toBe('pass');
      expect((await checked(input(AUTHOR, 'claude-opus-5-5'))).kind).toBe('skip');
      expect((await checked(input('octo/mbp/worker-third', 'claude-sonnet-5-5'))).kind).toBe(
        'skip',
      );
    }
  });

  it('[ADCA-104] a line of plan review or red review that carries the unmoved hint is skipped while the cooldown of the unmoved end runs, and is free after it (valid, exceptional)', () => {
    const running: Cooldown = {
      issue: 7,
      until: isoOf(SAMPLE_TIME + 1_800_000),
      why: 'handed-off',
      failures: 0,
    };
    const slot = sampleSlot();
    for (const state of ['plan-review', 'red-review']) {
      const line = { ...lineOf(UNMOVED_HINT), state, pull: undefined };
      const held = sampleState({ cooldowns: [running], slots: [slot] });
      expect(cheapSkip(line, slot, held, new Set(), WINDOW)?.code).toBe('cooldown');
      const ended = sampleState({
        cooldowns: [{ ...running, until: isoOf(SAMPLE_TIME - 1000) }],
        slots: [slot],
      });
      expect(cheapSkip(line, slot, ended, new Set(), WINDOW)).toBeUndefined();
    }
  });
});
