import { describe, expect, it } from '@rstest/core';
import { PICK_WAIT_MS } from '@better-effect/zf-model';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import {
  LUNA,
  OPUS,
  REVIEWS,
  SONNET,
  claimed,
  repeated,
  replay,
  statesOfTeam,
} from './support/board-replay.ts';
import type { Group, Team } from './support/board-replay.ts';

const GROUPS: readonly Group[] = [
  { stage: 'red-review', from: 100, count: 12, priority: 'priority:P1', pull: true },
  { stage: 'plan-review', from: 200, count: 10, priority: 'priority:P1', pull: true },
  { stage: 'code-review', from: 300, count: 35, priority: 'priority:P2', pull: true },
  { stage: 'green', from: 400, count: 15, priority: 'priority:P2', pull: true },
  { stage: 'green', from: 500, count: 32, priority: 'priority:P1', pull: true, held: 'owner' },
  { stage: 'plan', from: 600, count: 25, priority: 'priority:P1', pull: false },
  { stage: 'red', from: 700, count: 25, priority: 'priority:P1', pull: false },
  { stage: 'plan-review', from: 800, count: 10, priority: 'priority:P1', pull: false },
];

const TEAMS: readonly Team[] = [
  { prefix: 'opus', model: OPUS, count: 7, states: ['plan', 'red'] },
  { prefix: 'luna', model: LUNA, count: 11, states: REVIEWS },
  { prefix: 'sonnet', model: SONNET, count: 11, states: ['green'] },
];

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
