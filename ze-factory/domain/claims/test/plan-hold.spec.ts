import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { GhFailure } from '@better-effect/tools-pick';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { CandidatePorts } from '../src/candidate-ports.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig, CandidateSeed } from '../src/testkit/candidate-rig.ts';

const LIMITS = '- `wip-plan`: 2. The WIP limit.\n- `wip-code`: 10. The WIP limit.\n';
const FULL = [8, 9];

function rigOf(plan: readonly string[], seed: CandidateSeed = {}): CandidateRig {
  return candidateRig({
    numbers: [7, ...FULL],
    issues: [
      redIssue(7, ['stage:plan', ...plan]),
      ...FULL.map((number) => redIssue(number, ['stage:plan-review', 'priority:P2'])),
    ],
    limitsText: LIMITS,
    ...seed,
  });
}

function withBoard(r: CandidateRig, blocked: readonly number[]): CandidatePorts {
  const { source } = r.ports;
  return {
    ...r.ports,
    source: {
      ...source,
      board: (now) =>
        op<{ errors: GhFailure }>('blocked-board')(async (ctx) => {
          const read = await ctx.use(source.board(now));
          const issues = read.board.issues.map((issue) => ({
            ...issue,
            blockedBy: blocked.includes(issue.number) ? 1 : 0,
          }));
          return { ...read, board: { ...read.board, issues } };
        }),
    },
  };
}

async function tick(r: CandidateRig, ports: CandidatePorts = r.ports): Promise<ClaimTick> {
  const result = await claimForFreeSlots(
    { ...ports, states: ['plan'] },
    { now: r.clock.now(), exclude: [] },
  )({});
  return result.kind === 'ok' ? result.value : panic(new Error(`the tick ended: ${result.kind}`));
}

function whyOf(r: CandidateRig, issue: number): readonly unknown[] {
  return r.log.events
    .filter((event) => event.event === 'line-skipped' && event.detail?.['issue'] === issue)
    .map((event) => event.detail?.['why']);
}

function plansOf(result: ClaimTick): readonly number[] {
  return result.claimed.filter((each) => each.state === 'plan').map((each) => each.issue);
}

describe('plan hold: unit tests generated from this BDD description: Given a planner with one free slot and a plan review that holds as many issues as wip-plan, When the claims run, Then a new plan is skipped with the count in its text also when nothing else is free (PHD-01); When the plan is a hotfix or a P0, or plan review is under the limit, Then it is claimed (PHD-02); When an issue in plan review waits for an open dependency, Then it does not count for the hard hold and the plan is claimed as the last line (PHD-03); When a person named the item with --only, Then it is claimed (PHD-04); When the limit is invalid, Then the plan is claimed and the event names the key (PHD-05)', () => {
  it('[PHD-01] a new plan is not taken while plan review is full, also when nothing else is free (valid)', async () => {
    const r = rigOf(['priority:P1']);
    expect(plansOf(await tick(r))).toStrictEqual([]);
    expect(whyOf(r, 7)).toStrictEqual(['plan review is full: 2 of 2']);
    expect(r.tracker.calls.map((call) => call.method)).not.toContain('createRef');
  });

  it('[PHD-02] [regression] a P0, a hotfix and a plan under the limit are taken (valid)', async () => {
    expect(plansOf(await tick(rigOf(['priority:P0'])))).toStrictEqual([7]);
    expect(plansOf(await tick(rigOf(['priority:hotfix'])))).toStrictEqual([7]);
    const under = rigOf(['priority:P1'], { numbers: [7, 8] });
    expect(plansOf(await tick(under))).toStrictEqual([7]);
  });

  it('[PHD-03] a review that waits for an open dependency does not stop the planning of the work that it waits for (exceptional)', async () => {
    const r = rigOf(['priority:P1']);
    expect(plansOf(await tick(r, withBoard(r, [9])))).toStrictEqual([7]);
    const none = rigOf(['priority:P1']);
    expect(plansOf(await tick(none, withBoard(none, [])))).toStrictEqual([]);
  });

  it('[PHD-04] [regression] a plan that a person named with --only is taken while plan review is full (valid)', async () => {
    const caps = {
      only: [7],
      maxItems: null,
      maxItemsPerSlot: null,
      maxMinutes: null,
      maxPrs: null,
    };
    const r = rigOf(['priority:P1'], { state: sampleState({ slots: [sampleSlot()], caps }) });
    expect(plansOf(await tick(r))).toStrictEqual([7]);
  });

  it('[PHD-05] [regression] an invalid limit does not stop the planning and is named in an event (invalid)', async () => {
    const r = rigOf(['priority:P1'], { limitsText: '- `wip-code`: 10. x\n' });
    expect(plansOf(await tick(r))).toStrictEqual([7]);
    expect(r.log.events.find((event) => event.event === 'limit-invalid')?.detail).toMatchObject({
      key: 'wip-plan',
      issue: 7,
    });
  });
});
