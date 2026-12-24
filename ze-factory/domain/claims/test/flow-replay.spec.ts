import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { PullRequest } from '@better-effect/tools-pick';
import { PICK_WAIT_MS } from '@better-effect/zf-model';
import type { FlowConfig, PullSnapshot, SlotRecord, TrackerComment } from '@better-effect/zf-model';
import { samplePull, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { Claimed } from '../src/claim-types.ts';
import { comment } from '../src/testkit/claim-rig.ts';
import { WIP_TEXT, candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const FLOW: FlowConfig = { maxOpenPrs: 15, softOpenPrs: 10, planBuffer: 10 };
const AUTHOR = 'octo/mbp/mbp-worker-99';
const OPUS = 'claude-opus-5-6';
const SONNET = 'claude-sonnet-5-6';
const LUNA = 'gpt-6-luna';
const REVIEWS: readonly string[] = ['plan-review', 'red-review', 'code-review'];
const AT = '2026-12-17T12:00:00Z';
const PULL_GAP = 1000;

interface Group {
  readonly stage: string;
  readonly from: number;
  readonly count: number;
  readonly priority: string;
  readonly pull: boolean;
  readonly waits?: boolean;
}

interface Team {
  readonly prefix: string;
  readonly model: string;
  readonly count: number;
  readonly states: readonly string[];
}

const GROUPS: readonly Group[] = [
  { stage: 'red-review', from: 100, count: 12, priority: 'priority:P1', pull: true },
  { stage: 'plan-review', from: 200, count: 10, priority: 'priority:P1', pull: true },
  { stage: 'code-review', from: 300, count: 35, priority: 'priority:P2', pull: true },
  { stage: 'green', from: 400, count: 15, priority: 'priority:P2', pull: true },
  { stage: 'green', from: 500, count: 32, priority: 'priority:P1', pull: true, waits: true },
  { stage: 'plan', from: 600, count: 25, priority: 'priority:P1', pull: false },
  { stage: 'red', from: 700, count: 25, priority: 'priority:P1', pull: false },
  { stage: 'plan-review', from: 800, count: 10, priority: 'priority:P1', pull: false },
];

const TEAMS: readonly Team[] = [
  { prefix: 'opus', model: OPUS, count: 7, states: ['plan', 'red'] },
  { prefix: 'luna', model: LUNA, count: 11, states: REVIEWS },
  { prefix: 'sonnet', model: SONNET, count: 11, states: ['green'] },
];

function numbersOf(group: Group): readonly number[] {
  return Array.from({ length: group.count }, (_, index) => group.from + index);
}

function labelsOf(group: Group): readonly string[] {
  const waits = group.waits === true ? ['wait:owner'] : [];
  return [`stage:${group.stage}`, group.priority, ...waits];
}

function markersOf(number: number): readonly TrackerComment[] {
  const author = `worker=${AUTHOR} model=${OPUS}`;
  return [
    comment(number * 10, AT, `PLAN READY round=1 planner=${AUTHOR} model=${OPUS}`),
    comment(number * 10 + 1, AT, `RED READY round=1 ${author} sha=a`),
    comment(number * 10 + 2, AT, `GREEN READY round=1 ${author} sha=a`),
  ];
}

function snapshotOf(number: number): PullSnapshot {
  return samplePull(number + PULL_GAP, {
    body: `Closes #${String(number)}`,
    branch: `issue-${String(number)}`,
  });
}

function boardPullOf(pull: PullSnapshot): PullRequest {
  return {
    number: pull.number,
    draft: pull.draft,
    branch: pull.branch,
    headSha: pull.headSha,
    body: pull.body,
    trusted: true,
    sameRepository: true,
  };
}

function slotsOf(teams: readonly Team[]): readonly SlotRecord[] {
  return teams.flatMap((team) =>
    Array.from({ length: team.count }, (_, index) => {
      const name = `${team.prefix}-${String(index + 1)}`;
      return sampleSlot({
        slot: name,
        agentId: `octo/mbp/${name}`,
        model: team.model,
        vendor: team.model.split('-')[0] ?? team.model,
        terminal: { name, address: name },
      });
    }),
  );
}

function replay(groups: readonly Group[], teams: readonly Team[], width = 1): CandidateRig {
  const numbers = groups.flatMap((group) => numbersOf(group));
  const pulls = groups
    .filter((group) => group.pull)
    .flatMap((group) => numbersOf(group))
    .map((number) => snapshotOf(number));
  const r = candidateRig({
    state: sampleState({ slots: [...slotsOf(teams)] }),
    numbers,
    issues: groups.flatMap((group) =>
      numbersOf(group).map((number) => redIssue(number, labelsOf(group))),
    ),
    comments: Object.fromEntries(numbers.map((number) => [number, markersOf(number)])),
    pulls,
    boardPulls: pulls.map((pull) => boardPullOf(pull)),
    limitsText: `${WIP_TEXT}- \`claim-parallel\`: ${String(width)}. The slots at once.\n`,
  });
  const states = new Map(
    teams.flatMap((team) => slotsOf([team]).map((slot) => [slot.slot, team.states] as const)),
  );
  return { ...r, ports: { ...r.ports, flow: FLOW, slotStates: (slot) => states.get(slot) } };
}

async function claimed(r: CandidateRig): Promise<readonly Claimed[] | string> {
  const result = await run(claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] }));
  return result.kind === 'ok' ? result.value.claimed : result.kind;
}

function statesOfTeam(made: readonly Claimed[] | string, prefix: string): readonly string[] {
  if (typeof made === 'string') return [made];
  return made.filter((each) => each.slot.startsWith(prefix)).map((each) => each.state);
}

function repeated(count: number, state: string): readonly string[] {
  return Array.from({ length: count }, () => state);
}

function flowStops(r: CandidateRig): number {
  return r.log.events.filter((event) => event.detail?.['code'] === 'flow-limit').length;
}

describe('flow replay: unit tests generated from this BDD description: Given the board of a full repository with 104 open PRs and a limit of 15, and 29 free slots for plan and red, for reviews and for green, When one tick serves the slots, Then each review slot gets its own review line of the latest stage although reviews of an earlier stage with a higher priority fill the first page, each green slot gets its own green line and no slot gets a plan or a red; a stop by a limit is forgotten when the count falls; and a full plan buffer hides no red line behind a page of plans', () => {
  it.each([1, 8])(
    '[ADCA-132] 29 slots, %i at once, on 104 open PRs: 11 reviews of the latest stage, 11 greens, no plan and no red (valid)',
    async (width) => {
      const r = replay(GROUPS, TEAMS, width);
      const made = await claimed(r);
      expect(statesOfTeam(made, 'luna')).toStrictEqual(repeated(11, 'code-review'));
      expect(statesOfTeam(made, 'sonnet')).toStrictEqual(repeated(11, 'green'));
      expect(statesOfTeam(made, 'opus')).toStrictEqual([]);
      const issues = typeof made === 'string' ? [] : made.map((each) => each.issue);
      expect(new Set(issues).size).toBe(22);
      expect(flowStops(r)).toBe(7);
      expect(r.memory.passes.get('opus-1')?.skips).toStrictEqual(new Map([['flow-limit', 50]]));
    },
  );

  it('[ADCA-133] a red that the limit stopped is taken in the next pick after the count of open PRs fell (exceptional)', async () => {
    const red: Group = { stage: 'red', from: 700, count: 1, priority: 'priority:P1', pull: false };
    const review: Group = { ...red, stage: 'code-review', from: 300, count: 15, pull: true };
    const team: Team = { prefix: 'opus', model: OPUS, count: 1, states: ['plan', 'red'] };
    const full = replay([red, review], [team]);
    expect(await claimed(full)).toStrictEqual([]);
    expect(full.memory.refusals.size).toBe(0);
    await full.clock.advance(PICK_WAIT_MS + 1);
    const { source } = replay([red], [team]).ports;
    const made = await claimed({ ...full, ports: { ...full.ports, source } });
    expect(statesOfTeam(made, 'opus')).toStrictEqual(['red']);
  });

  it('[ADCA-134] a full plan buffer hides no red line behind more than one page of plans with a higher priority (invalid)', async () => {
    const plans: Group = {
      stage: 'plan',
      from: 600,
      count: 45,
      priority: 'priority:P1',
      pull: false,
    };
    const reds: Group = { ...plans, stage: 'red', from: 700, count: 10, priority: 'priority:P2' };
    const team: Team = { prefix: 'opus', model: OPUS, count: 2, states: ['plan', 'red'] };
    const r = replay([plans, reds], [team]);
    expect(statesOfTeam(await claimed(r), 'opus')).toStrictEqual(['red', 'red']);
  });
});
