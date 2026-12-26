import { describe, expect, it } from '@rstest/core';
import { DEFAULT_FLOW } from '@better-effect/zf-model';
import type { FlowConfig } from '@better-effect/zf-model';
import type { Pick } from '@better-effect/tools-pick';
import { aheadLines } from '../src/ahead-pick.ts';
import { flowStateOf, latestFirst } from '../src/flow-cap.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import { run } from '@better-effect/kernel';
import { LUNA, OPUS, SONNET, claimed, replay } from './support/board-replay.ts';
import type { Group, Team } from './support/board-replay.ts';

const P0 = 'priority:P0';
const P1 = 'priority:P1';
const P2 = 'priority:P2';
const P3 = 'priority:P3';
const AUTHOR = 'octo/mbp/mbp-worker-99';
const READY = `PLAN READY round=1 planner=${AUTHOR} model=${OPUS}`;
const STOPPED = `RELEASED stage=plan worker=${AUTHOR} lease-until=none reason=stopped`;
const NO_WIP = '- `claim-parallel`: 1. The slots at once.\n';
const ON: FlowConfig = { ...DEFAULT_FLOW, latestFirst: true, startedFirst: true };
const OFF: FlowConfig = { ...DEFAULT_FLOW, latestFirst: true };

const FRESH: Group = { stage: 'plan', from: 700, count: 90, priority: P1, pull: false, said: 'x' };
const BACK: Group = { stage: 'plan', from: 600, count: 1, priority: P3, pull: false, said: READY };
const TRIED: Group = { ...BACK, from: 650, said: STOPPED };
const MERGE: Group = { stage: 'merge', from: 100, count: 1, priority: P2, pull: true };
const PLANNERS = ['plan', 'plan-review', 'red', 'merge'];

function rig(
  groups: readonly Group[],
  count: number,
  flow: FlowConfig,
  states: readonly string[] = PLANNERS,
  model = LUNA,
): CandidateRig {
  const team: Team = { prefix: 'slot', model, count, states };
  const r = replay(groups, [team]);
  const ports = { ...r.ports, flow, limitsText: NO_WIP, prLines: { everyMinutes: 15 } };
  return { ...r, ports };
}

async function issuesOf(r: CandidateRig): Promise<readonly number[]> {
  const made = await claimed(r);
  return typeof made === 'string' ? [] : made.map((each) => each.issue);
}

function told(r: CandidateRig): readonly unknown[] {
  return r.log.events
    .filter((each) => each.event === 'new-work-started')
    .map((each) => each.detail);
}

function lineOf(number: number, state: string, more: Partial<Pick> = {}): Pick {
  return { number, state, priority: P1, pull: undefined, title: 't', hint: '', ...more };
}

describe('started work first: unit tests generated from this BDD description: Given a board with 90 fresh P1 plans, a P3 plan that came back from its review and a P3 plan whose run was stopped, When free slots pick with flow.startedFirst, Then the open PR comes first, then the plan that came back, then the stopped one, then the fresh plans, a new P0 passes the started plans and no open PR, a slot with no started line takes new work, and the event of new work tells what was left; and with the key off the priority decides as before', () => {
  it('[SFT-01] PR, came back, stopped, fresh, and no slot stays idle (valid)', async () => {
    const groups = [FRESH, BACK, TRIED, MERGE];
    const made = await issuesOf(rig(groups, 5, ON));
    expect(made).toStrictEqual([100, 600, 650, 700, 701]);
  });

  it('[SFT-02] with the key off or absent the fresh P1 plans come before the started P3 plans (valid)', async () => {
    const groups = [FRESH, BACK, TRIED, MERGE];
    for (const flow of [OFF, { ...OFF, startedFirst: false }]) {
      const r = rig(groups, 3, flow);
      expect(await issuesOf(r)).toStrictEqual([100, 700, 701]);
      expect(told(r)[0]).not.toHaveProperty('startedLeft');
    }
  });

  it('[SFT-03] a new P0 plan passes the started plans and does not pass an open PR (exceptional)', async () => {
    const hot: Group = { ...FRESH, from: 950, count: 1, priority: P0 };
    const r = rig([FRESH, BACK, MERGE, hot], 3, ON);
    expect(await issuesOf(r)).toStrictEqual([100, 950, 600]);
    expect(told(r)).toMatchObject([
      { issue: 950, progress: 'fresh', jumped: true, startedLeft: 1, startedLeftIssues: [600] },
      { issue: 600, progress: 'returned', jumped: false, startedLeft: 0 },
    ]);
  });

  it('[SFT-04] started lines that wait for a person, a blocker or a claim do not hold the slot, and the event counts them with the reason (invalid)', async () => {
    const groups: readonly Group[] = [
      FRESH,
      { ...BACK, from: 610, held: 'blocked' },
      { ...TRIED, from: 611, held: 'blocked' },
      { ...BACK, from: 612, held: 'owner' },
    ];
    const r = rig(groups, 1, ON);
    expect(await issuesOf(r)).toStrictEqual([700]);
    expect(told(r)).toMatchObject([
      {
        issue: 700,
        progress: 'fresh',
        jumped: false,
        startedLeft: 0,
        startedLeftIssues: [],
        startedWaiting: 2,
        startedReasons: { 'Open dependency other than a decision': 2 },
      },
    ]);
  });

  it('[SFT-05] an issue that a person puts first passes the started lines and is marked as jumped (exceptional)', async () => {
    const r = rig([FRESH, BACK, TRIED], 1, ON);
    const asked = { ...r, ports: { ...r.ports, first: [705] } };
    expect(await issuesOf(asked)).toStrictEqual([705]);
    expect(told(asked)).toMatchObject([
      { issue: 705, jumped: true, startedLeft: 2, startedLeftIssues: [600, 650] },
    ]);
  });

  it('[SFT-06] between lines with an open PR the one that came back is first and the latest stage follows, and lines with no progress keep the stage order (valid, invalid)', () => {
    const lines = [
      lineOf(1, 'red', { pull: 11, progress: 'returned' }),
      lineOf(2, 'merge', { pull: 12, progress: 'started' }),
      lineOf(3, 'green', { pull: 13, progress: 'returned' }),
      lineOf(4, 'plan', { progress: 'returned' }),
    ];
    const board = { issues: [], pulls: [], claimRefs: new Set<string>(), now: 0 };
    const order = (from: readonly Pick[], flow: FlowConfig): readonly number[] =>
      latestFirst(from, flowStateOf(board, flow)).map((line) => line.number);
    expect(order(lines, ON)).toStrictEqual([3, 1, 2, 4]);
    expect(order(lines, OFF)).toStrictEqual([2, 3, 1, 4]);
    expect(order(lines, { ...DEFAULT_FLOW, startedFirst: true })).toStrictEqual([1, 3, 2, 4]);
    const bare = lines.map(({ number, state, pull }) =>
      lineOf(number, state, pull === undefined ? {} : { pull }),
    );
    expect(order(bare, ON)).toStrictEqual([2, 3, 1, 4]);
  });

  it('[SFT-07] the tree of the next red is made for a red that came back before a fresh one of a higher priority, as the slot will pick (valid)', async () => {
    const red: Group = {
      stage: 'red',
      from: 800,
      count: 2,
      priority: P1,
      pull: false,
      said: READY,
    };
    const back = { ...red, from: 810, count: 1, priority: P2, said: `RED READY worker=${AUTHOR}` };
    const numbers = async (flow: FlowConfig): Promise<readonly number[]> => {
      const r = rig([red, back], 1, flow, ['red'], SONNET);
      const read = await run(r.ports.source.board(r.clock.now()));
      if (read.kind !== 'ok') return [];
      const input = { ...read.value, now: r.clock.now(), states: ['red'], want: 3 };
      const lines = await run(aheadLines(r.ports, { ...input, skip: new Set<number>() }));
      return lines.kind === 'ok' ? lines.value.map((line) => line.number) : [];
    };
    expect(await numbers(ON)).toStrictEqual([810, 800, 801]);
    expect(await numbers(OFF)).toStrictEqual([800, 801, 810]);
  });
});
