import { describe, expect, it } from '@rstest/core';
import type { Pick } from '@better-effect/tools-pick';
import { isoOf, TrackerError } from '@better-effect/zf-model';
import { sampleSlot } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import { wipOf } from '../src/candidate-order.ts';
import { flowStateOf } from '../src/flow-cap.ts';
import { tickReads } from '../src/tick-reads.ts';
import { claimTurns } from '../src/claim-turn.ts';
import { WIP_TEXT } from '../src/testkit/candidate-rig.ts';
import type { CandidatePorts } from '../src/candidate-ports.ts';
import type { Shared } from '../src/candidate-walk.ts';
import { noteNewWork, notePrLines } from '../src/pr-lines.ts';
import { comment } from '../src/testkit/claim-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import { op, panic, run } from '@better-effect/kernel';
import { LUNA, OPUS, REVIEWS, SONNET, claimed, replay } from './support/board-replay.ts';
import type { Group, Team } from './support/board-replay.ts';

const P1 = 'priority:P1';
const OPEN: Group = { stage: 'green', from: 100, count: 1, priority: P1, pull: true };
const NEW: Group = { stage: 'red', from: 700, count: 3, priority: P1, pull: false };
const CODERS: Team = { prefix: 'sonnet', model: SONNET, count: 1, states: ['red', 'green'] };
const EVERY = 15;

function watched(
  groups: readonly Group[],
  teams: readonly Team[],
  over: Partial<CandidatePorts> = {},
): CandidateRig {
  const r = replay(groups, teams);
  return { ...r, ports: { ...r.ports, prLines: { everyMinutes: EVERY }, ...over } };
}

function told(r: CandidateRig, event: string): readonly unknown[] {
  return r.log.events.filter((each) => each.event === event).map((each) => each.detail);
}

async function tick(r: CandidateRig): Promise<void> {
  await run(claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] }));
}

function lineOf(number: number, state: string, pull?: number): Pick {
  return { number, state, priority: P1, pull, title: 't', hint: '' };
}

async function sharedOf(r: CandidateRig, open: readonly number[] = []): Promise<Shared> {
  const read = await run(r.ports.source.board(r.clock.now()));
  if (read.kind !== 'ok') return panic(new Error(read.kind));
  const { board, details } = read.value;
  const knownBlockers = (): ReturnType<NonNullable<typeof details.knownBlockers>> =>
    open.map((number) => ({ number, open: true, labels: [] }));
  return {
    now: r.clock.now(),
    board,
    details: { ...details, knownBlockers },
    flow: flowStateOf(board),
    wip: wipOf(WIP_TEXT),
    reserved: new Set(),
    reads: tickReads(),
    turns: claimTurns(0),
  };
}

describe('pr lines: unit tests generated from this BDD description: Given a board with issues that have an open PR and the slots of a team, When a pick ends and prLines.everyMinutes is above 0, Then one event in that time tells how many of these lines a slot may take, why each other line waits, which lines no slot of the team can ever take, and which PRs have no issue on the board; When a slot starts a plan, a plan review or a red with no PR, Then one event names the lines with a PR that it could have taken and why it could not take the others; and with the key at 0 or absent no event is written', () => {
  it('[ADPR-01] a stage that no slot lists and a review that only the vendor of the author could do are gaps, and a line that waits for a person is none (valid)', async () => {
    const review: Group = { ...OPEN, stage: 'code-review', from: 200, count: 2 };
    const waits: Group = { ...OPEN, from: 300, held: 'owner' };
    const state = watched([review, waits], [CODERS]);
    await tick(state);
    expect(told(state, 'pr-lines')).toStrictEqual([
      {
        openPrs: 3,
        merged: 0,
        lines: 3,
        free: 0,
        freeIssues: [],
        reasons: { 'no slot lists the stage': 2, 'Waiting for owner': 1 },
        gaps: 2,
        gapIssues: [200, 201].map((issue) => ({
          issue,
          state: 'code-review',
          why: 'no slot lists the stage',
        })),
        noLine: 0,
        noLinePrs: [],
      },
    ]);
    const reviewers: Team = { prefix: 'opus', model: OPUS, count: 1, states: REVIEWS };
    const vendor = watched([review], [CODERS, reviewers]);
    await tick(vendor);
    expect(told(vendor, 'pr-lines')).toMatchObject([
      { gaps: 2, gapIssues: [{ why: 'no slot of another vendor' }, {}] },
    ]);
  });

  it('[ADPR-02] a line that a slot may take is free and no gap, a cooldown and the claim of this tick are named, and a PR with no issue on the board is listed (valid)', async () => {
    const reviewer: Team = { prefix: 'luna', model: LUNA, count: 1, states: REVIEWS };
    const r = watched([{ ...OPEN, stage: 'code-review', count: 4 }], [reviewer]);
    await run(
      r.ports.state.update((state) => ({
        ...state,
        cooldowns: [
          { issue: 101, until: isoOf(r.clock.now() + 60_000), failures: 1, why: 'stopped' },
        ],
      })),
    );
    const { source } = r.ports;
    const board: typeof source.board = (now) => async (signal) => {
      const read = await source.board(now)(signal);
      if (read.kind !== 'ok') return read;
      const issues = read.value.board.issues.filter((issue) => issue.number !== 102);
      return { ...read, value: { ...read.value, board: { ...read.value.board, issues } } };
    };
    await tick({ ...r, ports: { ...r.ports, source: { board } } });
    expect(told(r, 'pr-lines')).toMatchObject([
      { lines: 3, free: 1, freeIssues: [103], gaps: 0, noLine: 1, noLinePrs: [5102] },
    ]);
    expect(told(r, 'pr-lines')).toMatchObject([
      { reasons: { cooldown: 1, 'Another worker holds the claim': 1 } },
    ]);
  });

  it('[ADPR-03] the event comes again only after the time of the config, and with the key at 0 or absent neither event is written (invalid)', async () => {
    const r = watched([OPEN, NEW], [CODERS]);
    const shared = await sharedOf(r);
    for (const minutes of [0, EVERY - 1, EVERY, EVERY + 1]) {
      await run(notePrLines(r.ports, { ...shared, now: shared.now + minutes * 60_000 }));
    }
    expect(told(r, 'pr-lines')).toHaveLength(2);
    const off = watched([NEW], [CODERS], { prLines: { everyMinutes: 0 } });
    expect(await claimed(off)).toHaveLength(1);
    const absent = replay([NEW], [CODERS]);
    expect(await claimed(absent)).toHaveLength(1);
    for (const each of [off, absent]) {
      expect([...told(each, 'pr-lines'), ...told(each, 'new-work-started')]).toStrictEqual([]);
    }
  });

  it('[ADPR-07] a verdict that asks for changes and left the stage label, and an author marker with no worker id, are gaps that a person repairs (exceptional)', async () => {
    const author = 'octo/mbp/mbp-worker-99';
    const plan = `PLAN READY round=1 planner=${author} model=${OPUS}`;
    const stuck: Group = { ...OPEN, stage: 'plan-review', from: 300, said: plan };
    const nameless: Group = {
      ...OPEN,
      stage: 'code-review',
      from: 400,
      said: `GREEN READY round=1 model=${OPUS} sha=a`,
    };
    const reviewer: Team = { prefix: 'luna', model: LUNA, count: 1, states: REVIEWS };
    const r = watched([stuck, nameless], [reviewer]);
    const verdict = 'VERDICT: CHANGES_REQUESTED\nROUND: 1\nReviewer: octo/mbp/mbp-worker-98';
    r.tracker.addComment(300, comment(3009, '2026-12-17T12:30:00Z', verdict));
    await tick(r);
    const [event] = told(r, 'pr-lines');
    expect(event).toMatchObject({
      free: 0,
      gapIssues: [
        { issue: 300, why: 'the verdict did not move the stage' },
        { issue: 400, why: 'an author marker names no worker' },
      ],
    });
  });

  it('[ADPR-06] a PR that left the board counts as merged only when GitHub says so, and a failed read counts nothing (valid, exceptional)', async () => {
    const r = watched([{ ...OPEN, count: 4 }], [CODERS]);
    const first = await sharedOf(r);
    const ended = { closedAt: '', headRepository: 'o/r', crossRepository: false };
    const tracker = {
      ...r.ports.tracker,
      endedPullOf: (branch: string) =>
        op<{ errors: TrackerError }>('ended')(async (ctx) => {
          if (branch === 'issue-102') {
            const [message, write] = ['down', false] as const;
            return ctx.fail(
              new TrackerError({ message, class: 'outage', status: undefined, write }),
            );
          }
          const state = branch === 'issue-100' ? ('merged' as const) : ('closed' as const);
          return Promise.resolve({ ...ended, number: Number(branch.slice(6)) + 5000, state });
        }),
    };
    const ports = { ...r.ports, tracker };
    await run(notePrLines(ports, first));
    const pulls = first.board.pulls.slice(3);
    const later = { ...first, now: first.now + EVERY * 60_000, board: { ...first.board, pulls } };
    await run(notePrLines(ports, later));
    expect(told(r, 'pr-lines')).toMatchObject([
      { openPrs: 4, merged: 0 },
      { openPrs: 1, merged: 1 },
    ]);
  });

  it('[ADPR-04] a slot that starts a red while only another profile can take the PR lines missed none and says why, and a slot that takes a PR line writes no such event (valid)', async () => {
    const review: Group = { ...OPEN, stage: 'code-review', from: 200, count: 2 };
    const r = watched([review, NEW], [CODERS]);
    expect(await claimed(r)).toHaveLength(1);
    expect(told(r, 'new-work-started')).toStrictEqual([
      {
        issue: 700,
        state: 'red',
        prLines: 2,
        missed: 0,
        missedIssues: [],
        unblocks: false,
        reasons: { 'Stage outside worker profile': 2 },
      },
    ]);
    const open = watched([OPEN, NEW], [CODERS]);
    expect(await claimed(open)).toMatchObject([{ issue: 100 }]);
    expect(told(open, 'new-work-started')).toStrictEqual([]);
  });

  it('[ADPR-05] a PR line behind the claimed one that the slot could take is missed, one that it could not take is not, and a claim that frees a PR line says so (exceptional)', async () => {
    const r = watched([OPEN, NEW], [CODERS]);
    const lines = [lineOf(700, 'red'), lineOf(100, 'green', 5100), lineOf(101, 'green', 5101)];
    const input = {
      slot: sampleSlot(),
      claimed: { issue: 700, state: 'red', pull: undefined },
      lines,
      byIssue: new Map<number, string>(),
      takes: (line: Pick) => line.number === 100,
    };
    noteNewWork(r.ports, await sharedOf(r), input);
    noteNewWork(r.ports, await sharedOf(r, [700]), input);
    expect(told(r, 'new-work-started')).toMatchObject([
      { missed: 1, missedIssues: [100], unblocks: false },
      { missed: 1, unblocks: true },
    ]);
  });
});
