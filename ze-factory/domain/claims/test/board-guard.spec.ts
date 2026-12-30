import { describe, expect, it } from '@rstest/core';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import { LUNA, OPUS, REVIEWS, SONNET, claimed, replay } from './support/board-replay.ts';
import type { Group, Team } from './support/board-replay.ts';

const [P1, P2] = ['priority:P1', 'priority:P2'];
const NO_LIMIT = { maxOpenPrs: 0, softOpenPrs: 0, planBuffer: 0 };
const CODE: readonly string[] = ['red', 'green'];
const EVERY: readonly string[] = ['plan', ...REVIEWS, ...CODE, 'merge'];
const FABLE_STATES: readonly string[] = ['plan', ...REVIEWS];

function open(stage: string, from: number, count: number, held?: Group['held']): Group {
  const line = { stage, from, count, priority: P2, pull: true };
  return held === undefined ? line : { ...line, held };
}

const FREE: readonly Group[] = [
  open('green', 100, 5),
  open('plan', 120, 2),
  open('code-review', 140, 4),
  open('plan-review', 160, 2),
];

const SNAPSHOT: readonly Group[] = [
  ...FREE,
  open('code-review', 200, 2, 'blocked'),
  open('green', 210, 9, 'blocked'),
  open('green', 230, 3, 'owner'),
  open('merge', 240, 3, 'owner'),
  open('plan', 250, 7, 'blocked'),
  open('plan', 260, 1, 'owner'),
  open('plan-review', 270, 11, 'blocked'),
  open('plan-review', 290, 1, 'owner'),
  open('red', 300, 1, 'blocked'),
  open('red', 310, 3, 'owner'),
  { stage: 'plan-review', from: 400, count: 7, priority: P1, pull: false },
  { stage: 'plan-review', from: 420, count: 6, priority: P2, pull: false },
  { stage: 'plan', from: 500, count: 31, priority: P1, pull: false },
  { stage: 'plan', from: 540, count: 5, priority: P2, pull: false },
  { stage: 'red', from: 600, count: 7, priority: P1, pull: false },
  { stage: 'red', from: 620, count: 2, priority: P2, pull: false },
];

const TEAM: readonly Team[] = [
  { prefix: 'sonnet', model: SONNET, count: 10, states: CODE },
  { prefix: 'luna', model: LUNA, count: 5, states: CODE },
  { prefix: 'fable', model: 'claude-fable-5-2', count: 2, states: FABLE_STATES },
  { prefix: 'opus', model: OPUS, count: 20, states: EVERY },
  { prefix: 'grok', model: 'grok-4.7', count: 2, states: CODE },
  { prefix: 'astra', model: 'gpt-6.3-astra', count: 5, states: REVIEWS },
];

function guarded(groups: readonly Group[], teams: readonly Team[], width: number): CandidateRig {
  const r = replay(groups, teams, width);
  const policy = {
    ...r.ports.policy,
    sameVendorReviewers: ['claude'],
    planReviewerOf: () => undefined,
  };
  return {
    ...r,
    ports: { ...r.ports, policy, flow: NO_LIMIT, prLines: { everyMinutes: 1 } },
  };
}

function freeLines(states: readonly string[]): readonly number[] {
  return FREE.filter((group) => states.includes(group.stage)).flatMap((group) =>
    Array.from({ length: group.count }, (_, index) => group.from + index),
  );
}

function missedOf(r: CandidateRig): readonly unknown[] {
  return r.log.events
    .filter((event) => event.event === 'new-work-started')
    .map((event) => event.detail?.['missed']);
}

describe('board guard: unit tests generated from this BDD description: Given the counts of the board and of the team of 2026-12-25 with no limit of open PRs, 13 lines with an open PR that a slot may take and 58 lines of new work with a higher priority, When one tick serves the slots, Then no slot takes new work while a line with an open PR that it may take has no slot, for the whole team and for each profile alone, and the count of missed lines is 0', () => {
  it.each([1, 8])(
    '[ADBG-01] the whole team, %i at once: each free line with a PR has a slot before any new work starts (valid)',
    async (width) => {
      const r = guarded(SNAPSHOT, TEAM, width);
      const made = await claimed(r);
      const issues = new Set(typeof made === 'string' ? [] : made.map((each) => each.issue));
      expect(freeLines(EVERY).filter((issue) => !issues.has(issue))).toStrictEqual([]);
      const missed = missedOf(r);
      expect(missed.length).toBeGreaterThan(0);
      expect(missed.every((count) => count === 0)).toBe(true);
    },
  );

  it.each(TEAM.map((team) => [team.prefix, team] as const))(
    '[ADBG-02] one slot of the profile %s takes a line with a PR and starts no new work (valid)',
    async (_prefix, team) => {
      const made = await claimed(guarded(SNAPSHOT, [{ ...team, count: 1 }], 1));
      expect(made).toHaveLength(1);
      const [first] = typeof made === 'string' ? [] : made;
      expect(freeLines(team.states)).toContain(first?.issue);
    },
  );

  it('[ADBG-03] with no free line with a PR the slots start new work and none is missed (exceptional)', async () => {
    const r = guarded(SNAPSHOT.slice(FREE.length), TEAM, 1);
    const made = await claimed(r);
    expect(typeof made === 'string' ? made : made.every((each) => each.pull === undefined)).toBe(
      true,
    );
    expect(new Set(missedOf(r))).toStrictEqual(new Set([0]));
  });
});
