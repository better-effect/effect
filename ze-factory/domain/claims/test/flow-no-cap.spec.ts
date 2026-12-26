import { describe, expect, it } from '@rstest/core';
import { DEFAULT_FLOW } from '@better-effect/zf-model';
import type { Claimed } from '../src/claim-types.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import {
  FLOW,
  LUNA,
  OPUS,
  REVIEWS,
  SONNET,
  claimed,
  repeated,
  replay,
} from './support/board-replay.ts';
import type { Group, Team } from './support/board-replay.ts';

const P1 = 'priority:P1';
const P2 = 'priority:P2';
const NEW_FROM = 700;
const WIP_FULL = '- `wip-plan`: 15. The limit.\n- `wip-code`: 10. The limit.\n';
const NO_CAPS = { ...DEFAULT_FLOW, readyPlansPerPriority: 0 };
const OLD_LIMITS = { ...FLOW, readyPlansPerPriority: 0 };
const NO_WIP = '- `claim-parallel`: 4. The slots at once.\n';

const OPEN: readonly Group[] = [
  { stage: 'merge', from: 100, count: 2, priority: P1, pull: true },
  { stage: 'code-review', from: 200, count: 3, priority: P1, pull: true },
  { stage: 'green', from: 300, count: 26, priority: P1, pull: true },
  { stage: 'red-review', from: 400, count: 4, priority: P1, pull: true },
  { stage: 'red', from: 450, count: 8, priority: P1, pull: true },
  { stage: 'plan-review', from: 500, count: 17, priority: P1, pull: true },
  { stage: 'plan', from: 600, count: 12, priority: P1, pull: true },
];
const FRESH: readonly Group[] = [
  { stage: 'plan', from: NEW_FROM, count: 30, priority: P1, pull: false },
  { stage: 'red', from: 800, count: 20, priority: P1, pull: false },
  { stage: 'plan-review', from: 900, count: 20, priority: P1, pull: false },
];
const BOARD: readonly Group[] = [...FRESH, ...OPEN];

function uncapped(groups: readonly Group[], team: Team, limitsText = WIP_FULL): CandidateRig {
  const r = replay(groups, [team]);
  return { ...r, ports: { ...r.ports, flow: NO_CAPS, limitsText } };
}

function teamOf(model: string, count: number, states: readonly string[]): Team {
  return { prefix: 'slot', model, count, states };
}

async function madeBy(r: CandidateRig): Promise<readonly Claimed[]> {
  const made = await claimed(r);
  expect(made).toBeInstanceOf(Array);
  return typeof made === 'string' ? [] : made;
}

function statesOf(made: readonly Claimed[]): readonly string[] {
  return made.map((each) => each.state);
}

function newOf(made: readonly Claimed[]): readonly number[] {
  return made.map((each) => each.issue).filter((issue) => issue >= NEW_FROM);
}

describe('no flow caps: unit tests generated from this BDD description: Given the shape of the live board, 72 open PRs in every stage and 70 new lines with no PR, and flow limits of 0, When the free slots of each profile pick, Then each profile takes its lines with an open PR first, the stage closest to done first, and goes on with new work when they are used up; a new P0 does not pass an open PR; between two open PRs the priority comes before the stage, as the pick order says; the soft hold of the WIP limits still sorts new red behind new plans, and the word off lifts it; the old limits stop the new work again; and with latestFirst the stage decides between the open PRs, over the whole list, with no limit', () => {
  it('[ADCA-145] a review profile takes merge, code review, red review and plan review with a PR before a new plan review (valid)', async () => {
    const made = await madeBy(uncapped(BOARD, teamOf(LUNA, 28, [...REVIEWS, 'merge'])));
    expect(statesOf(made)).toStrictEqual([
      ...repeated(2, 'merge'),
      ...repeated(3, 'code-review'),
      ...repeated(4, 'red-review'),
      ...repeated(19, 'plan-review'),
    ]);
    expect(newOf(made)).toStrictEqual([900, 901]);
  });

  it('[ADCA-146] a build profile takes green, then red with a PR, and only then a new red (valid)', async () => {
    const made = await madeBy(uncapped(BOARD, teamOf(SONNET, 37, ['red', 'green'])));
    expect(statesOf(made)).toStrictEqual([...repeated(26, 'green'), ...repeated(11, 'red')]);
    expect(newOf(made)).toStrictEqual([800, 801, 802]);
  });

  it('[ADCA-147] a plan and red profile takes its lines with a PR first and then new work that the old limits stopped (valid, invalid)', async () => {
    const team = teamOf(OPUS, 24, ['plan', 'red']);
    const made = await madeBy(uncapped(BOARD, team, NO_WIP));
    expect(statesOf(made)).toStrictEqual([
      ...repeated(8, 'red'),
      ...repeated(12, 'plan'),
      ...repeated(4, 'red'),
    ]);
    expect(newOf(made)).toStrictEqual([800, 801, 802, 803]);
    const old = uncapped(BOARD, team);
    const capped = await madeBy({ ...old, ports: { ...old.ports, flow: OLD_LIMITS } });
    expect(capped).toHaveLength(20);
    expect(newOf(capped)).toStrictEqual([]);
  });

  it('[ADCA-148] a profile of every stage goes from merge to plan, and no new line comes before an open PR (valid)', async () => {
    const all = ['merge', 'code-review', 'green', 'red-review', 'red', 'plan-review', 'plan'];
    const made = await madeBy(uncapped(BOARD, teamOf(LUNA, 74, all), NO_WIP));
    const open = statesOf(made).slice(0, 72);
    expect(open).toStrictEqual(all.flatMap((state) => open.filter((each) => each === state)));
    expect(new Set(open).size).toBe(all.length);
    expect(newOf(made.slice(0, 72))).toStrictEqual([]);
    expect(newOf(made)).toHaveLength(2);
  });

  it('[ADCA-149] a new P0 plan comes after an open PR of P2, and before the other new work (exceptional)', async () => {
    const groups: readonly Group[] = [
      { stage: 'plan', from: 950, count: 1, priority: 'priority:P0', pull: false },
      { stage: 'red', from: 800, count: 3, priority: P1, pull: false },
      { stage: 'red', from: 450, count: 1, priority: P2, pull: true },
    ];
    const made = await madeBy(uncapped(groups, teamOf(OPUS, 3, ['plan', 'red'])));
    expect(made.map((each) => each.issue)).toStrictEqual([450, 950, 800]);
  });

  it('[ADCA-150] between two lines with an open PR the priority comes before the stage with no limit, and the stage alone decides at the limit (valid, invalid)', async () => {
    const groups: readonly Group[] = [
      { stage: 'green', from: 300, count: 15, priority: P2, pull: true },
      { stage: 'red', from: 450, count: 1, priority: P1, pull: true },
    ];
    const team = teamOf(SONNET, 2, ['red', 'green']);
    const r = uncapped(groups, team);
    expect(statesOf(await madeBy(r))).toStrictEqual(['red', 'green']);
    const full = uncapped(groups, team);
    const made = await madeBy({ ...full, ports: { ...full.ports, flow: FLOW } });
    expect(statesOf(made)).toStrictEqual(['green', 'green']);
  });

  it('[ADCA-151] a full code stage puts a new red behind a new plan, and a file with no such line puts the later stage first again (valid, invalid)', async () => {
    const groups: readonly Group[] = [
      { stage: 'green', from: 300, count: 10, priority: P1, pull: true },
      { stage: 'plan', from: NEW_FROM, count: 3, priority: P1, pull: false },
      { stage: 'red', from: 800, count: 3, priority: P1, pull: false },
    ];
    const team = teamOf(OPUS, 1, ['plan', 'red']);
    expect(statesOf(await madeBy(uncapped(groups, team)))).toStrictEqual(['plan']);
    expect(statesOf(await madeBy(uncapped(groups, team, NO_WIP)))).toStrictEqual(['red']);
  });

  it('[ADCA-153] with latestFirst a merge of P2 behind a page of P1 greens comes first with no limit, new work stays behind every open PR in its own order, and false keeps the priority first (valid, invalid)', async () => {
    const groups: readonly Group[] = [
      { stage: 'red', from: 800, count: 1, priority: P2, pull: false },
      { stage: 'plan', from: NEW_FROM, count: 1, priority: P1, pull: false },
      { stage: 'green', from: 300, count: 45, priority: P1, pull: true },
      { stage: 'merge', from: 100, count: 1, priority: P2, pull: true },
    ];
    const team = teamOf(LUNA, 48, ['merge', 'green', 'red', 'plan']);
    const withKey = (latestFirst: boolean): CandidateRig => {
      const r = uncapped(groups, team);
      return { ...r, ports: { ...r.ports, flow: { ...NO_CAPS, latestFirst } } };
    };
    expect(statesOf(await madeBy(withKey(true)))).toStrictEqual([
      'merge',
      ...repeated(45, 'green'),
      'plan',
      'red',
    ]);
    expect(statesOf(await madeBy(withKey(false))).indexOf('merge')).toBe(45);
  });
});
