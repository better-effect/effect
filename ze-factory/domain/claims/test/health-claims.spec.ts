import { describe, expect, it } from '@rstest/core';
import { PICK_WAIT_MS, isoOf } from '@better-effect/zf-model';
import type { FlowConfig } from '@better-effect/zf-model';
import { sampleVendorPolicy } from '@better-effect/zf-testkit';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import { FULL_BOARD } from './fixtures/full-board.ts';
import { OPUS, REVIEWS, claimed, repeated, replay } from './support/board-replay.ts';
import type { Group, Team } from './support/board-replay.ts';

const NO_LIMIT: FlowConfig = { maxOpenPrs: 0, softOpenPrs: 0, planBuffer: 0 };
const ALL_STAGES: readonly string[] = ['plan', 'red', 'green', 'merge', ...REVIEWS];
const LATEST_FIRST: readonly string[] = [
  'merge',
  'code-review',
  'green',
  'red-review',
  'red',
  'plan-review',
  'plan',
];
const REVIEW_LINES = 118;
const REVIEW_LINES_WITH_PR = 54;
const LIVE_SLOTS = 44;
const STUCK_SLOTS = 15;
const PASSES = 10;
const COOLING: Group = {
  stage: 'green',
  from: 21,
  count: 2,
  priority: 'priority:P0',
  pull: false,
};
const STUCK_ISSUES: readonly number[] = [20, 21, 22];
const UNCLEAR: Group = { ...COOLING, from: 20, count: 1, said: 'DISPUTE ACCEPTED' };

function teamOf(count: number, states: readonly string[]): Team {
  return { prefix: 'opus', model: OPUS, count, states };
}

function withPorts(r: CandidateRig, ports: Partial<CandidateRig['ports']>): CandidateRig {
  return { ...r, ports: { ...r.ports, ...ports } };
}

function sameVendor(r: CandidateRig): CandidateRig {
  return withPorts(r, {
    policy: {
      ...sampleVendorPolicy(),
      sameVendorReviewers: ['claude'],
      planReviewerOf: () => undefined,
    },
  });
}

interface Taken {
  readonly issue: number;
  readonly state: string;
}

async function taken(r: CandidateRig): Promise<readonly Taken[]> {
  const made = await claimed(r);
  expect(made).toBeInstanceOf(Array);
  return typeof made === 'string' ? [] : made;
}

function distinct(made: readonly Taken[]): number {
  return new Set(made.map(({ issue }) => issue)).size;
}

function skipsOf(r: CandidateRig, issue: number): number {
  return r.log.events.filter(
    (event) => event.event === 'line-skipped' && event.detail?.['issue'] === issue,
  ).length;
}

function closestToMerge(count: number): readonly string[] {
  const usable = FULL_BOARD.filter((group) => group.held === undefined && group.pull);
  return LATEST_FIRST.flatMap((stage) =>
    usable
      .filter((group) => group.stage === stage)
      .flatMap((group) => repeated(group.count, stage)),
  ).slice(0, count);
}

async function stuck(slots: number, behind: readonly Group[]): Promise<CandidateRig> {
  const r = sameVendor(replay([UNCLEAR, COOLING, ...behind], [teamOf(slots, ALL_STAGES)]));
  const until = isoOf(r.clock.now() + PASSES * 10 * PICK_WAIT_MS);
  await r.ports.state.update((state) => ({
    ...state,
    cooldowns: STUCK_ISSUES.slice(1).map((issue) => ({ issue, until, why: 'failed', failures: 1 })),
  }))({});
  return r;
}

describe('health of the claims: unit tests generated from this BDD description: Given the recorded board of 2026-12-24 with 118 free review lines, 104 open PRs and authors of one vendor, When free slots of the same vendor pick, Then as many reviews are claimed in one pass as there are slots or lines, a line that nobody can take hides no usable line and is written once for each slot at most, and with the limit of open PRs reached every slot takes the stage closest to merge and no plan and no red (HLB-01 to HLB-07)', () => {
  it.each([1, 16, 29, 44, 130])(
    '[HLB-01] %i free slots and 118 review lines give at least the smaller number of different reviews in one pass (valid)',
    async (slots) => {
      const r = withPorts(sameVendor(replay(FULL_BOARD, [teamOf(slots, REVIEWS)])), {
        flow: NO_LIMIT,
      });
      const made = await taken(r);
      expect(distinct(made)).toBeGreaterThanOrEqual(Math.min(slots, REVIEW_LINES));
      expect(made.filter(({ state }) => !REVIEWS.includes(state))).toStrictEqual([]);
    },
  );

  it.each([44, 130])(
    '[HLB-02] with the limit of open PRs reached %i free slots take at least the smaller number of slots and the 54 review lines that have a PR (valid)',
    async (slots) => {
      const made = await taken(sameVendor(replay(FULL_BOARD, [teamOf(slots, REVIEWS)])));
      expect(distinct(made)).toBeGreaterThanOrEqual(Math.min(slots, REVIEW_LINES_WITH_PR));
    },
  );

  it('[HLB-03] the replay shows the incident: a policy with no same-vendor reviewer claims no review of the same board (invalid)', async () => {
    const r = replay(FULL_BOARD, [teamOf(LIVE_SLOTS, REVIEWS)]);
    expect(await taken(r)).toStrictEqual([]);
  });

  it('[HLB-04] three lines that nobody can take stand first and hide no line: 15 slots claim 15 different other items in one pass (valid)', async () => {
    const made = await taken(await stuck(STUCK_SLOTS, FULL_BOARD));
    expect(distinct(made)).toBe(STUCK_SLOTS);
    expect(made.filter(({ issue }) => STUCK_ISSUES.includes(issue))).toStrictEqual([]);
  });

  it('[HLB-05] when only the three lines are left, 15 slots over 10 passes write each of them at most once for each slot and read the unclear one at most once for each slot (invalid)', async () => {
    const r = await stuck(STUCK_SLOTS, []);
    for (let pass = 0; pass < PASSES; pass += 1) {
      expect(await taken(r)).toStrictEqual([]);
      await r.clock.advance(PICK_WAIT_MS + 1);
    }
    expect(r.log.events.filter((event) => event.event === 'pick-empty')).toHaveLength(
      STUCK_SLOTS * PASSES,
    );
    for (const issue of STUCK_ISSUES) {
      expect(skipsOf(r, issue)).toBeGreaterThanOrEqual(1);
      expect(skipsOf(r, issue)).toBeLessThanOrEqual(STUCK_SLOTS);
    }
    const reads = r.tracker.calls.filter((call) => call.method === 'issue');
    expect(reads.length).toBeLessThanOrEqual(STUCK_SLOTS);
  });

  it('[HLB-06] with the limit of open PRs reached 44 slots of every stage take the 44 usable lines closest to merge, and no plan and no red (valid)', async () => {
    const made = await taken(sameVendor(replay(FULL_BOARD, [teamOf(LIVE_SLOTS, ALL_STAGES)])));
    const states = made.map(({ state }) => state);
    expect(states.toSorted()).toStrictEqual(closestToMerge(LIVE_SLOTS).toSorted());
    expect(states).not.toContain('plan');
    expect(states).not.toContain('red');
    expect(distinct(made)).toBe(LIVE_SLOTS);
  });

  it.todo(
    '[HLB-08] a line that the limit of open PRs stops is written at most once for each slot over 10 passes (waits for a change that writes a flow-limit skip once)',
  );

  it('[HLB-07] with the limit reached and only plans and reds with no PR to take, no slot starts one (exceptional)', async () => {
    const reviews: Group = {
      ...COOLING,
      stage: 'code-review',
      count: 15,
      pull: true,
      held: 'owner',
    };
    const plan: Group = { ...COOLING, stage: 'plan', from: 50, priority: 'priority:P1' };
    const red: Group = { ...plan, stage: 'red', from: 60 };
    const r = sameVendor(replay([reviews, plan, red], [teamOf(4, ALL_STAGES)]));
    expect(await taken(r)).toStrictEqual([]);
    expect(r.memory.passes.get('opus-1')?.skips).toStrictEqual(new Map([['flow-limit', 4]]));
  });
});
