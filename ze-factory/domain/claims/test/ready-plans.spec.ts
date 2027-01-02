import { describe, expect, it } from '@rstest/core';
import { OWN_HINT, PRIORITY_ORDER } from '@better-effect/tools-pick';
import type { Board, Issue, Pick } from '@better-effect/tools-pick';
import { DEFAULT_FLOW } from '@better-effect/zf-model';
import type { FlowConfig } from '@better-effect/zf-model';
import { flowCheck, flowLoadOf } from '../src/flow-cap.ts';
import { OLD_ISO } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import { OPUS, claimed, replay, statesOfTeam } from './support/board-replay.ts';
import type { Group, Team } from './support/board-replay.ts';

const [P1, P2] = ['priority:P1', 'priority:P2'];
const FULL_P1 = 'ready plans of priority:P1: 5, the cap is 5';
const NONE: ReadonlySet<number> = new Set();
const PLANNER: Team = { prefix: 'opus', model: OPUS, count: 1, states: ['plan'] };
const REDS: Group = { stage: 'red', from: 700, count: 5, priority: P1, pull: false };
const STOPPED = 'RELEASED stage=plan reason=stopped';
const PLANS: Group = {
  stage: 'plan',
  from: 600,
  count: 2,
  priority: P1,
  pull: false,
  said: STOPPED,
};

function red(number: number, labels: readonly string[], patch: Partial<Issue> = {}): Issue {
  return {
    number,
    title: '',
    labels: ['stage:red', ...labels],
    createdAt: OLD_ISO,
    body: '',
    blockedBy: 0,
    blocking: 0,
    ...patch,
  };
}

function reds(count: number, priority: string): readonly Issue[] {
  return Array.from({ length: count }, (_, index) =>
    red(index + 1, [priority], { blocking: priority === 'priority:P3' ? 1 : 0 }),
  );
}

function boardOf(issues: readonly Issue[], refs: readonly string[] = []): Board {
  return { issues, pulls: [], claimRefs: new Set(refs), now: Date.parse(OLD_ISO) };
}

function plan(patch: Partial<Pick> = {}): Pick {
  return {
    number: 99,
    state: 'plan',
    priority: P1,
    pull: undefined,
    title: '',
    hint: '',
    ...patch,
  };
}

function kindOf(line: Pick, board: Board, flow?: FlowConfig): string {
  return flowCheck(line, flowLoadOf(board), NONE, flow).kind;
}

function rigOf(groups: readonly Group[], team: Team = PLANNER, flow = DEFAULT_FLOW): CandidateRig {
  const r = replay(groups, [team]);
  return { ...r, ports: { ...r.ports, flow } };
}

function eventsOf(r: CandidateRig, name: string): readonly unknown[] {
  return r.log.events.filter((event) => event.event === name).map((event) => event.detail);
}

describe('ready plans: unit tests generated from this BDD description: Given the approved plans of each priority level that a worker can take to red, When a slot reads its lines, Then a level with 5 such plans gives no line in plan, also for an urgent level and a plan that blocks another issue; a plan that came back and a plan with an open PR are work in progress and go on; a claimed plan, a blocked plan and a plan that waits for the owner do not count; another level and each other stage go on; the value 0 turns the cap off; and an idle slot names the full level', () => {
  it('excludes parked plans from the ready count', () => {
    const load = flowLoadOf(boardOf([red(1, ['priority:P3'])]));
    expect(load.readyPlans.size).toBe(0);
    expect(load.approvedPlans).toBe(0);
  });

  it.each([...PRIORITY_ORDER])(
    '[RPC-01] with 5 ready plans of %s no plan line of the level is free, and with 4 it is (valid, invalid)',
    (priority) => {
      const line = plan({ priority });
      expect(flowCheck(line, flowLoadOf(boardOf(reds(5, priority))), NONE)).toStrictEqual({
        kind: 'stop',
        skip: {
          code: 'flow-limit',
          why: `ready plans of ${priority}: 5, the cap is 5`,
        },
      });
      expect(kindOf(line, boardOf(reds(4, priority)))).toBe('free');
    },
  );

  it('[RPC-02] a new plan whose issue blocks another issue stops too, and a plan with a PR, a returned plan and the own claim of the slot go on (exceptional)', () => {
    const board = boardOf([
      ...reds(5, P1),
      { ...red(99, []), labels: ['stage:plan', P1], blocking: 2 },
    ]);
    expect(kindOf(plan(), board)).toBe('stop');
    expect(kindOf(plan({ number: 98, pull: 5 }), board)).toBe('free');
    const load = flowLoadOf(board, new Set([97]));
    expect(flowCheck(plan({ number: 97 }), load, NONE).kind).toBe('free');
    expect(flowCheck(plan(), load, NONE).kind).toBe('stop');
    expect(kindOf(plan({ hint: OWN_HINT }), board)).toBe('free');
  });

  it('[RPC-03] a claimed plan, a plan that waits for the owner, a blocked plan and an item of another stage do not count, and an item with no priority counts as P2 (valid, invalid)', () => {
    const other = { ...red(9, []), labels: ['stage:plan-review', P1] };
    const cases: readonly Board[] = [
      boardOf([...reds(4, P1), red(9, [P1])], ['claim/red-9']),
      boardOf([...reds(4, P1), red(9, [P1, 'wait:owner'])]),
      boardOf([...reds(4, P1), red(9, [P1], { blockedBy: 1 })]),
      boardOf([...reds(4, P1), other]),
    ];
    for (const board of cases) {
      expect(flowLoadOf(board).readyPlans).toStrictEqual(new Map([[P1, 4]]));
      expect(kindOf(plan(), board)).toBe('free');
    }
    expect(flowLoadOf(boardOf([red(1, [])])).readyPlans).toStrictEqual(new Map([[P2, 1]]));
  });

  it('[RPC-04] a full level leaves the plans of each other level free (valid)', () => {
    const board = boardOf(reds(9, P1));
    for (const priority of PRIORITY_ORDER) {
      expect(kindOf(plan({ priority }), board)).toBe(priority === P1 ? 'stop' : 'free');
    }
  });

  it('[RPC-05] a full level leaves each other stage free (valid)', () => {
    const board = boardOf(reds(9, P1));
    for (const state of ['plan-review', 'red', 'red-review', 'green', 'code-review', 'merge']) {
      expect(kindOf(plan({ state }), board)).toBe('free');
    }
  });

  it('[RPC-06] the config sets the cap, and 0 turns it off (valid, exceptional)', () => {
    const board = boardOf(reds(5, P1));
    expect(kindOf(plan(), board, { ...DEFAULT_FLOW, readyPlansPerPriority: 6 })).toBe('free');
    expect(kindOf(plan(), board, { ...DEFAULT_FLOW, readyPlansPerPriority: 2 })).toBe('stop');
    expect(kindOf(plan(), board, { ...DEFAULT_FLOW, readyPlansPerPriority: 0 })).toBe('free');
  });

  it('[RPC-07] a slot passes the plans of the full level and takes a plan of the next level, and without the cap it takes the first plan (valid, invalid)', async () => {
    const groups = [REDS, PLANS, { ...PLANS, from: 650, priority: P2 }];
    expect(await claimed(rigOf(groups))).toMatchObject([{ issue: 650, state: 'plan' }]);
    const off = rigOf(groups, PLANNER, { ...DEFAULT_FLOW, readyPlansPerPriority: 0 });
    expect(await claimed(off)).toMatchObject([{ issue: 600, state: 'plan' }]);
  });

  it.each([
    ['a returned plan', { said: 'PLAN READY round=1 planner=octo/mbp/w9 model=claude-opus-5-6' }],
    ['a plan with an open PR', { pull: true }],
  ])(
    '[RPC-10] %s is taken while the level is full, with and without startedFirst, and the new plans before it are not (valid)',
    async (_name, patch) => {
      const old: Group = { ...PLANS, from: 650, count: 1, ...patch };
      for (const startedFirst of [true, false]) {
        const r = rigOf(
          [REDS, PLANS, old],
          { ...PLANNER, count: 2 },
          { ...DEFAULT_FLOW, startedFirst },
        );
        expect(await claimed(r)).toMatchObject([{ issue: 650, state: 'plan' }]);
      }
    },
  );

  it('[RPC-11] a plan with a comment and no hand-off is new and is not taken, and one below the cap is (invalid)', async () => {
    expect(await claimed(rigOf([REDS, PLANS]))).toStrictEqual([]);
    const below: readonly Group[] = [{ ...REDS, count: 4 }, PLANS];
    expect(await claimed(rigOf(below))).toMatchObject([{ issue: 600, state: 'plan' }]);
  });

  it('[RPC-08] a slot of plan and red takes a red while the level is full (valid)', async () => {
    const team = { ...PLANNER, states: ['plan', 'red'] };
    const made = await claimed(rigOf([PLANS, REDS], team));
    expect(statesOfTeam(made, 'opus')).toStrictEqual(['red']);
  });

  it('[RPC-09] a planner that the cap leaves idle writes one event for each full level, and its empty pick counts each stopped plan (exceptional)', async () => {
    const groups = [REDS, PLANS].flatMap((group) => [
      group,
      { ...group, from: group.from + 200, priority: P2 },
    ]);
    const r = rigOf(groups);
    expect(await claimed(r)).toStrictEqual([]);
    expect(eventsOf(r, 'line-skipped')).toStrictEqual([
      { issue: 600, code: 'flow-limit', why: FULL_P1 },
      { issue: 800, code: 'flow-limit', why: FULL_P1.replace('P1', 'P2') },
    ]);
    expect(eventsOf(r, 'pick-empty')).toMatchObject([{ lines: 4, skips: { 'flow-limit': 4 } }]);
  });
});
