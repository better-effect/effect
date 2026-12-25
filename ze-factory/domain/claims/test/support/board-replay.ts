import { map } from '@better-effect/core';
import { run } from '@better-effect/kernel';
import type { PullRequest } from '@better-effect/tools-pick';
import type { FlowConfig, PullSnapshot, SlotRecord, TrackerComment } from '@better-effect/zf-model';
import { samplePull, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../../src/candidates.ts';
import type { Claimed } from '../../src/claim-types.ts';
import { comment } from '../../src/testkit/claim-rig.ts';
import { WIP_TEXT, candidateRig, redIssue } from '../../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../../src/testkit/candidate-rig.ts';

export const FLOW: FlowConfig = { maxOpenPrs: 15, softOpenPrs: 10, planBuffer: 10 };
const AUTHOR = 'octo/mbp/mbp-worker-99';
export const OPUS = 'claude-opus-5-6';
export const SONNET = 'claude-sonnet-5-6';
export const LUNA = 'gpt-6-luna';
export const REVIEWS: readonly string[] = ['plan-review', 'red-review', 'code-review'];
const AT = '2026-12-17T12:00:00Z';
const PULL_GAP = 5000;
const BLOCKER = Object.freeze({ number: 9999, open: true, labels: Object.freeze(['stage:red']) });

export interface Group {
  readonly stage: string;
  readonly from: number;
  readonly count: number;
  readonly priority: string;
  readonly pull: boolean;
  readonly held?: 'owner' | 'blocked' | 'claimed';
  readonly said?: string;
}

export interface Team {
  readonly prefix: string;
  readonly model: string;
  readonly count: number;
  readonly states: readonly string[];
}

function numbersOf(group: Group): readonly number[] {
  return Array.from({ length: group.count }, (_, index) => group.from + index);
}

function labelsOf(group: Group): readonly string[] {
  const waits = group.held === 'owner' ? ['wait:owner'] : [];
  return [`stage:${group.stage}`, group.priority, ...waits];
}

function recorded(r: CandidateRig, blocked: ReadonlySet<number>): CandidateRig {
  const { source } = r.ports;
  const board: typeof source.board = (now) =>
    map(source.board(now), (read) => ({
      ...read,
      board: {
        ...read.board,
        issues: read.board.issues.map((issue) => ({
          ...issue,
          updatedAt: AT,
          blockedBy: blocked.has(issue.number) ? 1 : 0,
        })),
      },
    }));
  return { ...r, ports: { ...r.ports, source: { board } } };
}

function markersOf(group: Group, number: number): readonly TrackerComment[] {
  if (group.said !== undefined) return [comment(number * 10, AT, group.said)];
  const author = `worker=${AUTHOR} model=${OPUS}`;
  const plan = comment(number * 10, AT, `PLAN READY round=1 planner=${AUTHOR} model=${OPUS}`);
  if (group.stage === 'plan-review') return [plan];
  return [
    plan,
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
    updatedAt: AT,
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

export function replay(groups: readonly Group[], teams: readonly Team[], width = 1): CandidateRig {
  const numbers = groups.flatMap((group) => numbersOf(group));
  const pulls = groups
    .filter((group) => group.pull)
    .flatMap((group) => numbersOf(group))
    .map((number) => snapshotOf(number));
  const heldAs = (held: Group['held']): readonly Group[] =>
    groups.filter((group) => group.held === held);
  const blocked = heldAs('blocked').flatMap((group) => numbersOf(group));
  const plain = candidateRig({
    state: sampleState({ slots: [...slotsOf(teams)] }),
    numbers,
    refs: heldAs('claimed').flatMap((group) =>
      numbersOf(group).map((number) => `claim/${group.stage}-${String(number)}`),
    ),
    blockers: Object.fromEntries(blocked.map((number) => [number, [BLOCKER]])),
    issues: groups.flatMap((group) =>
      numbersOf(group).map((number) => redIssue(number, labelsOf(group))),
    ),
    comments: Object.fromEntries(
      groups.flatMap((group) =>
        numbersOf(group).map((number) => [number, markersOf(group, number)] as const),
      ),
    ),
    pulls,
    boardPulls: pulls.map((pull) => boardPullOf(pull)),
    limitsText: `${WIP_TEXT}- \`claim-parallel\`: ${String(width)}. The slots at once.\n`,
  });
  const r = recorded(plain, new Set(blocked));
  const states = new Map(
    teams.flatMap((team) => slotsOf([team]).map((slot) => [slot.slot, team.states] as const)),
  );
  return { ...r, ports: { ...r.ports, flow: FLOW, slotStates: (slot) => states.get(slot) } };
}

export async function claimed(r: CandidateRig): Promise<readonly Claimed[] | string> {
  const result = await run(claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] }));
  return result.kind === 'ok' ? result.value.claimed : result.kind;
}

export function statesOfTeam(made: readonly Claimed[] | string, prefix: string): readonly string[] {
  if (typeof made === 'string') return [made];
  return made.filter((each) => each.slot.startsWith(prefix)).map((each) => each.state);
}

export function repeated(count: number, state: string): readonly string[] {
  return Array.from({ length: count }, () => state);
}
