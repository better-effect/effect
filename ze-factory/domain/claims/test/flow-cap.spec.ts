import { describe, expect, it } from '@rstest/core';
import { OWN_HINT } from '@better-effect/tools-pick';
import type { Board, Issue, Pick, PullRequest } from '@better-effect/tools-pick';
import type { FlowConfig } from '@better-effect/zf-model';
import { run } from '@better-effect/kernel';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { CandidatePorts } from '../src/candidates.ts';
import { flowCheck, flowLoadOf, flowStateOf, latestFirst, startsPr } from '../src/flow-cap.ts';
import { OLD_ISO, candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const NOW = Date.parse('2026-12-18T09:00:00Z');
const FLOW: FlowConfig = { maxOpenPrs: 3, softOpenPrs: 2, planBuffer: 2 };
const NONE: ReadonlySet<number> = new Set();

function issue(number: number, labels: readonly string[], blocking = 0): Issue {
  return { number, title: '', labels, createdAt: OLD_ISO, body: '', blockedBy: 0, blocking };
}

function pull(number: number, closes?: number): PullRequest {
  return {
    number,
    draft: true,
    branch: `branch-${String(number)}`,
    headSha: `sha-${String(number)}`,
    body: closes === undefined ? 'by hand' : `Closes #${String(closes)}`,
    trusted: true,
    sameRepository: true,
  };
}

function boardOf(
  issues: readonly Issue[],
  pulls: readonly PullRequest[],
  refs: readonly string[] = [],
): Board {
  return { issues, pulls, claimRefs: new Set(refs), now: NOW };
}

function line(patch: Partial<Pick> = {}): Pick {
  return {
    number: 7,
    state: 'red',
    priority: 'priority:P1',
    pull: undefined,
    title: '',
    hint: '',
    ...patch,
  };
}

function pullsOf(count: number): readonly PullRequest[] {
  return Array.from({ length: count }, (_, index) => pull(100 + index));
}

async function claimedBy(r: CandidateRig, flow: FlowConfig): Promise<readonly number[]> {
  const ports: CandidatePorts = { ...r.ports, flow };
  const result = await run(claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] }));
  if (result.kind !== 'ok') return [];
  return result.value.claimed.map((made) => made.issue);
}

function skipsOf(r: CandidateRig): readonly unknown[] {
  return r.log.events
    .filter((event) => event.event === 'line-skipped')
    .map((event) => event.detail);
}

describe('flow cap: unit tests generated from this BDD description: Given a board with the open PRs of the whole repository, the red claims that have no PR yet and the approved plans that wait for red, When a slot reads a line, Then at the maximum no line of plan, plan review or red without a PR is taken, the lines that close a PR stay free and go in the order of the latest stage first, at the soft level new work waits for all other lines, a full plan buffer stops new plans only, and an urgent line, a line with a PR and the own claim of the slot are never stopped; a limit of 0 is off; a line whose issue blocks another issue is never stopped, so the cap cannot hold the work that an open PR waits for, over each link of a chain; and two slots of one tick do not pass the maximum together', () => {
  it('[ADCA-123] the load counts every open PR, a red claim with no PR once, and the approved plans that nobody holds (valid)', () => {
    const issues = [
      issue(1, ['stage:red']),
      issue(2, ['stage:red']),
      issue(3, ['stage:red']),
      issue(4, ['stage:red', 'wait:owner']),
      issue(5, ['stage:green']),
    ];
    const load = flowLoadOf(
      boardOf(issues, [pull(10), pull(11, 3)], ['claim/red-1', 'claim/red-3', 'claim/green-5']),
    );
    expect(load.openPrs).toBe(2);
    expect([...load.redClaims]).toStrictEqual([1]);
    expect(load.approvedPlans).toBe(1);
  });

  it('[ADCA-124] at the maximum plan, plan review and red with no PR stop, and the stages that close a PR stay free (invalid)', () => {
    const load = flowLoadOf(boardOf([], pullsOf(3)));
    for (const state of ['plan', 'plan-review', 'red']) {
      expect(flowCheck(line({ state }), load, NONE, FLOW)).toStrictEqual({
        kind: 'stop',
        skip: { code: 'flow-limit', why: 'open PRs 3, the limit is 3' },
      });
    }
    for (const state of ['red-review', 'green', 'code-review', 'merge', 'decide']) {
      expect(flowCheck(line({ state }), load, NONE, FLOW)).toStrictEqual({ kind: 'free' });
    }
  });

  it('[ADCA-125] a line with a PR, an urgent line and the own claim are free at the maximum (exceptional)', () => {
    const load = flowLoadOf(boardOf([], pullsOf(9)));
    for (const patch of [{ pull: 5 }, { priority: 'priority:P0' }, { hint: OWN_HINT }]) {
      expect(flowCheck(line(patch), load, NONE, FLOW)).toStrictEqual({ kind: 'free' });
    }
  });

  it('[ADCA-126] at the soft level new work comes later, below it new work is free, and a limit of 0 or no limit is off (valid)', () => {
    const soft = flowLoadOf(boardOf([], pullsOf(2)));
    expect(flowCheck(line(), soft, NONE, FLOW)).toStrictEqual({ kind: 'later' });
    expect(flowCheck(line(), flowLoadOf(boardOf([], pullsOf(1))), NONE, FLOW)).toStrictEqual({
      kind: 'free',
    });
    const many = flowLoadOf(boardOf([], pullsOf(99)));
    expect(flowCheck(line(), many, NONE)).toStrictEqual({ kind: 'free' });
  });

  it('[ADCA-127] a full plan buffer stops a new plan and not a red (invalid)', () => {
    const load = flowLoadOf(boardOf([issue(1, ['stage:red']), issue(2, ['stage:red'])], []));
    expect(flowCheck(line({ state: 'plan' }), load, NONE, FLOW)).toStrictEqual({
      kind: 'stop',
      skip: { code: 'flow-limit', why: 'approved plans 2, the limit is 2' },
    });
    expect(flowCheck(line(), load, NONE, FLOW)).toStrictEqual({ kind: 'free' });
  });

  it('[ADCA-141] at the maximum a new line whose issue blocks another issue is free in plan, plan review and red (valid)', () => {
    const load = flowLoadOf(boardOf([issue(7, ['stage:plan'], 2)], pullsOf(9)));
    expect([...load.unblockers]).toStrictEqual([7]);
    for (const state of ['plan', 'plan-review', 'red']) {
      expect(flowCheck(line({ state }), load, NONE, FLOW)).toStrictEqual({ kind: 'free' });
    }
  });

  it('[ADCA-142] at the maximum a new line that blocks nothing still stops beside one that blocks (invalid)', () => {
    const load = flowLoadOf(
      boardOf([issue(7, ['stage:red'], 1), issue(8, ['stage:red'])], pullsOf(3)),
    );
    expect(flowCheck(line({ number: 8 }), load, NONE, FLOW).kind).toBe('stop');
    expect(flowCheck(line({ number: 7 }), load, NONE, FLOW)).toStrictEqual({ kind: 'free' });
  });

  it('[ADCA-143] a full plan buffer and the soft level do not hold a line that blocks another issue, and a board with no blocking issue has no such line (exceptional)', () => {
    const issues = [issue(1, ['stage:red']), issue(2, ['stage:red']), issue(7, ['stage:plan'], 1)];
    const full = flowLoadOf(boardOf(issues, pullsOf(2)));
    expect(flowCheck(line({ state: 'plan' }), full, NONE, FLOW)).toStrictEqual({ kind: 'free' });
    expect(flowCheck(line({ number: 9, state: 'plan' }), full, NONE, FLOW).kind).toBe('stop');
    expect(flowLoadOf(boardOf([issue(1, ['stage:red'])], [])).unblockers.size).toBe(0);
  });

  it('[ADCA-144] each link of a chain that ends at an issue with an open PR is free at the maximum and with a full plan buffer, also as a plan line, and a plan beside the chain stops (valid, invalid)', () => {
    const chain = [
      { ...issue(1, ['stage:green']), blockedBy: 1 },
      { ...issue(2, ['stage:red'], 1), blockedBy: 1 },
      issue(3, ['stage:plan'], 1),
    ];
    const waiting = [issue(4, ['stage:red']), issue(5, ['stage:red'])];
    const board = boardOf(
      [...chain, ...waiting, issue(6, ['stage:plan'])],
      [...pullsOf(8), pull(200, 1)],
    );
    const load = flowLoadOf(board);
    expect(load.approvedPlans).toBeGreaterThanOrEqual(FLOW.planBuffer);
    for (const flow of [FLOW, { ...FLOW, maxOpenPrs: 0, softOpenPrs: 0 }]) {
      expect(flowCheck(line({ number: 2 }), load, NONE, flow)).toStrictEqual({ kind: 'free' });
      const plan = flowCheck(line({ number: 3, state: 'plan' }), load, NONE, flow);
      expect(plan).toStrictEqual({ kind: 'free' });
      expect(flowCheck(line({ number: 6, state: 'plan' }), load, NONE, flow).kind).toBe('stop');
    }
  });

  it('[ADCA-128] at the maximum the latest stage comes first after the own claim, and below it the order stays (valid)', () => {
    const lines = [
      line({ number: 1, state: 'plan', pull: 1 }),
      line({ number: 2, state: 'green', pull: 2 }),
      line({ number: 3, state: 'code-review', pull: 3 }),
      line({ number: 4, state: 'merge', pull: 4 }),
      line({ number: 5, state: 'red-review', pull: 5 }),
      line({ number: 6, state: 'red', pull: 6, hint: OWN_HINT }),
    ];
    const full = flowStateOf(boardOf([], pullsOf(3)), FLOW);
    expect(latestFirst(lines, full).map((each) => each.number)).toStrictEqual([6, 4, 3, 2, 5, 1]);
    expect(latestFirst(lines, flowStateOf(boardOf([], []), FLOW))).toBe(lines);
  });

  it('[ADCA-129] startsPr is true for a red line with no PR only (valid, invalid)', () => {
    expect(startsPr(line())).toBe(true);
    expect(startsPr(line({ pull: 3 }))).toBe(false);
    expect(startsPr(line({ state: 'green' }))).toBe(false);
  });

  it('[ADCA-130] two free slots of one tick start one red when one PR is left below the maximum (exceptional)', async () => {
    const seed = {
      issues: [redIssue(7), redIssue(8)],
      numbers: [7, 8],
      state: sampleState({
        slots: [
          sampleSlot(),
          sampleSlot({ slot: 'mbp-worker-2', agentId: 'octo/mbp/mbp-worker-2' }),
        ],
      }),
    };
    const open = candidateRig(seed);
    expect(await claimedBy(open, { ...FLOW, maxOpenPrs: 0, softOpenPrs: 0 })).toHaveLength(2);
    const capped = candidateRig(seed);
    expect(await claimedBy(capped, { ...FLOW, maxOpenPrs: 1, softOpenPrs: 0 })).toHaveLength(1);
  });

  it('[ADCA-131] at the maximum a slot claims no new red and writes one skip event for the pass (invalid)', async () => {
    const r = candidateRig({
      issues: [redIssue(7), redIssue(8)],
      numbers: [7, 8],
      boardPulls: pullsOf(3),
    });
    expect(await claimedBy(r, FLOW)).toStrictEqual([]);
    expect(skipsOf(r)).toStrictEqual([
      { issue: 7, why: 'open PRs 3, the limit is 3', code: 'flow-limit' },
    ]);
  });
});
