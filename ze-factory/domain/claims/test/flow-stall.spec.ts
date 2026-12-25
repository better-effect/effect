import { describe, expect, it } from '@rstest/core';
import { map } from '@better-effect/core';
import { err, run } from '@better-effect/kernel';
import { PickError } from '@better-effect/tools-pick';
import type { PullRequest } from '@better-effect/tools-pick';
import type { FlowConfig, SlotRecord, StallConfig } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { CandidatePorts } from '../src/candidates.ts';
import { STALL_REPEAT_MS, STALL_ROOTS, firstLinesOf } from '../src/flow-stall.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const MINUTE = 60_000;
const FULL: FlowConfig = { maxOpenPrs: 2, softOpenPrs: 0, planBuffer: 0 };
const ROOT = { issue: 30, code: 'wait-owner', holds: 1 };

function pull(number: number, issue: number): PullRequest {
  return {
    number,
    draft: true,
    branch: `issue-${String(issue)}`,
    headSha: `sha-${String(number)}`,
    body: `Closes #${String(issue)}`,
    trusted: true,
    sameRepository: true,
  };
}

const failing = async () => Promise.resolve(err(new PickError({ message: 'HTTP 502' })));

function slotsOf(count: number): readonly SlotRecord[] {
  return Array.from({ length: count }, (_, index) => {
    const name = `mbp-worker-${String(index + 1)}`;
    return sampleSlot({
      slot: name,
      agentId: `octo/mbp/${name}`,
      terminal: { name, address: name },
    });
  });
}

async function busy(r: CandidateRig, slots: number): Promise<void> {
  await run(
    r.ports.state.update((state) => ({
      ...state,
      slots: state.slots.map((slot, index) =>
        index < slots
          ? { ...slot, phase: 'running', run: sampleRun({ issue: 900 + index, claimCommentId: 1 }) }
          : { ...slot, phase: 'free', run: null },
      ),
    })),
  );
}

async function watchedWindow(maxRuns: number): Promise<Stage> {
  const s = stage({ afterMinutes: 10, maxRuns }, 44);
  await busy(s.r, 1);
  for (let minute = 0; minute <= 12; minute += 1) {
    await s.tick();
    await s.r.clock.advance(MINUTE);
  }
  await busy(s.r, 0);
  await s.tick();
  for (let minute = 1; minute <= 9; minute += 1) {
    await s.r.clock.advance(MINUTE);
    await s.tick();
  }
  await s.r.clock.advance(0.7 * MINUTE);
  await busy(s.r, 1);
  await s.tick();
  return s;
}

interface Stage {
  readonly r: CandidateRig;
  readonly labels: Map<number, readonly string[]>;
  readonly tick: (patch?: Partial<CandidatePorts>) => Promise<number>;
  readonly told: (event: string) => readonly unknown[];
}

function stage(stall?: StallConfig, count = 1): Stage {
  const waiting = ['stage:green', 'wait:owner'];
  const r = candidateRig({
    issues: [redIssue(7), redIssue(30, waiting), redIssue(31, waiting)],
    numbers: [7, 30, 31],
    boardPulls: [pull(100, 30), pull(101, 31)],
    state: sampleState({ slots: slotsOf(count) }),
  });
  const labels = new Map<number, readonly string[]>();
  const { source } = r.ports;
  const board: typeof source.board = (now) =>
    map(source.board(now), (read) => ({
      ...read,
      board: {
        ...read.board,
        issues: read.board.issues.map((issue) => ({
          ...issue,
          labels: labels.get(issue.number) ?? issue.labels,
        })),
      },
    }));
  const base: CandidatePorts = {
    ...r.ports,
    source: { board },
    flow: FULL,
    ...(stall === undefined ? {} : { stall }),
  };
  return {
    r,
    labels,
    tick: async (patch = {}) => {
      const ports = { ...base, ...patch };
      const result = await run(claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] }));
      return result.kind === 'ok' ? result.value.claimed.length : -1;
    },
    told: (event) => r.log.events.filter((each) => each.event === event).map((each) => each.detail),
  };
}

describe('flow stall: unit tests generated from this BDD description: Given a runner with no more slots at work than stall.maxRuns while the open PRs are at the limit, When the board is read again after the time of the config, Then one event tells the counts and the roots, the same picture is told again only after 30 minutes, a new picture is told at once, one run more than allowed is told as moving, and so is a count of open PRs that falls below the limit; a red claim with no PR counts as an open PR; with no limit of open PRs a stall is told only with withoutLimit, and only while an issue has an open PR; below the limit, with the detector off or before the time nothing is told; and with rootsFirst the roots of a told stall come after the first lines of the person and before all other lines', () => {
  it('[FST-01] nothing is told before 10 minutes, then one event has the counts and the roots with no title (valid)', async () => {
    const s = stage();
    await s.tick();
    await s.r.clock.advance(8 * MINUTE);
    await s.tick();
    expect(s.told('flow-stalled')).toStrictEqual([]);
    await s.r.clock.advance(2 * MINUTE);
    await s.tick();
    expect(s.told('flow-stalled')).toStrictEqual([
      {
        minutes: 10,
        maxRuns: 0,
        openPrs: 2,
        limit: 2,
        issues: 2,
        reasons: { 'wait-owner': 2 },
        rootCount: 2,
        roots: [ROOT, { ...ROOT, issue: 31 }],
      },
    ]);
  });

  it('[FST-02] the same picture is quiet for 30 minutes, and a changed picture is told at the next board read (valid)', async () => {
    const s = stage();
    await s.tick();
    for (const wait of [10 * MINUTE, 5 * MINUTE, STALL_REPEAT_MS - 5 * MINUTE - 1]) {
      await s.r.clock.advance(wait);
      await s.tick();
    }
    expect(s.told('flow-stalled')).toHaveLength(1);
    await s.r.clock.advance(3 * MINUTE);
    await s.tick();
    expect(s.told('flow-stalled')).toHaveLength(2);
    s.labels.set(31, []);
    await s.r.clock.advance(3 * MINUTE);
    await s.tick();
    expect(s.told('flow-stalled')).toHaveLength(3);
    expect(s.told('flow-stalled').at(-1)).toMatchObject({
      reasons: { 'no-stage': 1, 'wait-owner': 1 },
    });
  });

  it('[FST-03] a claim after a told stall writes one moving event and starts the time again (valid)', async () => {
    const s = stage();
    await s.tick();
    await s.r.clock.advance(12 * MINUTE);
    await s.tick();
    await s.r.clock.advance(3 * MINUTE);
    expect(await s.tick({ flow: { ...FULL, maxOpenPrs: 0 } })).toBe(1);
    expect(s.told('flow-moving')).toStrictEqual([{ minutes: 15, slots: 1 }]);
    expect(s.r.memory.stall).toStrictEqual({ idleSince: undefined, said: undefined });
    await s.tick();
    expect(s.told('flow-moving')).toHaveLength(1);
  });

  it('[FST-04] the detector is quiet with 0 minutes, below the limit and with no limit, and a claim with no told stall is no event (invalid)', async () => {
    for (const patch of [
      { stall: { afterMinutes: 0, maxRuns: 2 } },
      { flow: { ...FULL, maxOpenPrs: 3 }, states: ['merge'] },
      { flow: { ...FULL, maxOpenPrs: 0 }, states: ['merge'] },
    ]) {
      const s = stage();
      await s.tick(patch);
      await s.r.clock.advance(60 * MINUTE);
      await s.tick(patch);
      expect(s.told('flow-stalled')).toStrictEqual([]);
    }
    const fresh = stage();
    expect(await fresh.tick({ flow: { ...FULL, maxOpenPrs: 0 } })).toBe(1);
    expect(fresh.told('flow-moving')).toStrictEqual([]);
  });

  it('[FST-30] with no limit and withoutLimit an idle team with open PRs is told with the limit 0, and one run more than allowed ends it (valid)', async () => {
    const s = stage({ afterMinutes: 10, maxRuns: 0, withoutLimit: true });
    const open = { flow: { ...FULL, maxOpenPrs: 0 }, states: ['merge'] };
    await s.tick(open);
    await s.r.clock.advance(12 * MINUTE);
    await s.tick(open);
    expect(s.told('flow-stalled')).toMatchObject([
      { minutes: 12, openPrs: 2, limit: 0, issues: 2, reasons: { 'wait-owner': 2 } },
    ]);
    await busy(s.r, 1);
    await s.r.clock.advance(3 * MINUTE);
    await s.tick(open);
    expect(s.told('flow-moving')).toStrictEqual([{ minutes: 15, slots: 1 }]);
  });

  it('[FST-31] with no limit nothing is told when withoutLimit is false, and a limit that is not reached stays quiet also with it (invalid)', async () => {
    for (const [withoutLimit, maxOpenPrs] of [
      [false, 0],
      [true, 3],
    ] as const) {
      const s = stage({ afterMinutes: 10, maxRuns: 0, withoutLimit });
      const patch = { flow: { ...FULL, maxOpenPrs }, states: ['merge'] };
      await s.tick(patch);
      await s.r.clock.advance(12 * MINUTE);
      await s.tick(patch);
      expect(s.told('flow-stalled')).toStrictEqual([]);
    }
  });

  it('[FST-32] with no limit an idle team on a board with no open PR is no stall, and a told stall ends when the last PR goes (exceptional)', async () => {
    const s = stage({ afterMinutes: 10, maxRuns: 0, withoutLimit: true });
    const open = { flow: { ...FULL, maxOpenPrs: 0 }, states: ['merge'] };
    const { source } = s.r.ports;
    const board: typeof source.board = (now) =>
      map(source.board(now), (read) => ({ ...read, board: { ...read.board, pulls: [] } }));
    const bare = { ...open, source: { board } };
    await s.tick(bare);
    await s.r.clock.advance(12 * MINUTE);
    await s.tick(bare);
    expect(s.told('flow-stalled')).toStrictEqual([]);
    await s.r.clock.advance(3 * MINUTE);
    await s.tick(open);
    expect(s.told('flow-stalled')).toHaveLength(1);
    await s.r.clock.advance(3 * MINUTE);
    await s.tick(bare);
    expect(s.told('flow-moving')).toHaveLength(1);
  });

  it('[FST-06] a window with one run among 44 slots and then a gap of 9.7 minutes is told when 2 runs are allowed, and is quiet when none is (valid, invalid)', async () => {
    const strict = await watchedWindow(0);
    expect(strict.told('flow-stalled')).toStrictEqual([]);
    const s = await watchedWindow(2);
    expect(s.told('flow-stalled')).toHaveLength(1);
    expect(s.told('flow-stalled')[0]).toMatchObject({ minutes: 10, maxRuns: 2, openPrs: 2 });
    expect(s.told('flow-moving')).toStrictEqual([]);
  });

  it('[FST-07] as many runs as allowed keep the stall, and one run more is told as moving and starts the time again (exceptional)', async () => {
    const s = stage({ afterMinutes: 10, maxRuns: 2 }, 4);
    await busy(s.r, 2);
    await s.tick();
    await s.r.clock.advance(10 * MINUTE);
    await s.tick();
    expect(s.told('flow-stalled')).toHaveLength(1);
    await busy(s.r, 3);
    await s.r.clock.advance(3 * MINUTE);
    await s.tick();
    expect(s.told('flow-moving')).toStrictEqual([{ minutes: 13, slots: 3 }]);
    await busy(s.r, 0);
    await s.r.clock.advance(3 * MINUTE);
    await s.tick();
    expect(s.told('flow-stalled')).toHaveLength(1);
  });

  it('[FST-08] a told stall ends when the open PRs fall below the limit, and the time starts again (valid)', async () => {
    const s = stage();
    const below = { flow: { ...FULL, maxOpenPrs: 3 }, states: ['merge'] };
    await s.tick();
    await s.r.clock.advance(12 * MINUTE);
    await s.tick();
    await s.r.clock.advance(3 * MINUTE);
    await s.tick(below);
    await s.tick(below);
    expect(s.told('flow-moving')).toStrictEqual([{ minutes: 15, slots: 0 }]);
    await s.r.clock.advance(9 * MINUTE);
    await s.tick();
    expect(s.told('flow-stalled')).toHaveLength(1);
    await s.r.clock.advance(3 * MINUTE);
    await s.tick();
    expect(s.told('flow-stalled')).toHaveLength(2);
    expect(s.told('flow-stalled').at(-1)).toMatchObject({ minutes: 12 });
  });

  it('[FST-09] the count of the event holds a red claim with no PR, so it is never below the limit that it names (exceptional)', async () => {
    const s = stage();
    const { source } = s.r.ports;
    const board: typeof source.board = (now) =>
      map(source.board(now), (read) => ({
        ...read,
        board: { ...read.board, claimRefs: new Set(['claim/red-7']) },
      }));
    const patch = { source: { board }, flow: { ...FULL, maxOpenPrs: 3 }, states: ['merge'] };
    await s.tick(patch);
    await s.r.clock.advance(12 * MINUTE);
    await s.tick(patch);
    expect(s.told('flow-stalled')).toMatchObject([{ openPrs: 3, limit: 3 }]);
  });

  it('[FST-10] rootsFirst puts the roots after the lines that a person put first, once each, and only in a told stall (valid, invalid)', () => {
    const { memory } = stage().r;
    const stall = { afterMinutes: 10, maxRuns: 0, rootsFirst: true };
    expect(firstLinesOf({ first: [5], memory, stall })).toStrictEqual([5]);
    memory.stall.said = { at: 1, picture: '', roots: [9, 5, 3] };
    expect(firstLinesOf({ first: [5], memory, stall })).toStrictEqual([5, 9, 3]);
    expect(firstLinesOf({ first: [5], memory })).toStrictEqual([5]);
    const off = { ...stall, rootsFirst: false };
    expect(firstLinesOf({ first: [5], memory, stall: off })).toStrictEqual([5]);
  });

  it('[FST-11] a told stall keeps no issue with a PR that holds back only itself as a root for the order (exceptional)', async () => {
    const s = stage();
    await s.tick();
    await s.r.clock.advance(10 * MINUTE);
    await s.tick();
    expect(s.told('flow-stalled')).toHaveLength(1);
    expect(s.r.memory.stall.said?.roots).toStrictEqual([]);
  });

  it('[FST-12] in a told stall a slot takes the line of a root before an older line of the same stage only with rootsFirst (valid, invalid)', async () => {
    for (const [rootsFirst, issue] of [
      [true, 8],
      [false, 7],
    ] as const) {
      const r = candidateRig({ issues: [redIssue(7), redIssue(8)], numbers: [7, 8] });
      r.memory.stall.said = { at: 0, picture: '', roots: [8] };
      const ports = { ...r.ports, stall: { afterMinutes: 0, maxRuns: 0, rootsFirst } };
      const result = await run(claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] }));
      expect(
        result.kind === 'ok' ? result.value.claimed.map((each) => each.issue) : [],
      ).toStrictEqual([issue]);
    }
  });

  it('[FST-05] the event holds the 10 largest roots and the count of all, and a failed board read tells nothing (exceptional)', async () => {
    const s = stage({ afterMinutes: 1, maxRuns: 0 });
    const { source } = s.r.ports;
    const numbers = Array.from({ length: STALL_ROOTS + 2 }, (_, index) => 200 + index);
    const board: typeof source.board = (now) =>
      map(source.board(now), (read) => ({
        ...read,
        board: {
          ...read.board,
          issues: numbers.map((number) => ({
            ...redIssue(number, []),
            blockedBy: 0,
            blocking: 0,
          })),
          pulls: numbers.map((number) => pull(number + 1000, number)),
        },
      }));
    await s.tick({ source: { board } });
    await s.r.clock.advance(3 * MINUTE);
    await s.tick({ source: { board: () => failing } });
    expect(s.told('flow-stalled')).toStrictEqual([]);
    await s.r.clock.advance(3 * MINUTE);
    await s.tick({ source: { board } });
    const [told] = s.told('flow-stalled');
    expect(told).toMatchObject({ rootCount: STALL_ROOTS + 2 });
    expect(told).toHaveProperty('roots.length', STALL_ROOTS);
  });

  it('[FST-10] with ownerWaits the stall event lists the issues that wait for the owner, and their age alone does not tell it again (valid)', async () => {
    const s = stage({ afterMinutes: 10, maxRuns: 0, ownerWaits: 1 });
    await s.tick();
    await s.r.clock.advance(10 * MINUTE);
    await s.tick();
    expect(s.told('flow-stalled')).toMatchObject([
      { ownerCount: 2, owner: [{ issue: 30, holds: 1 }] },
    ]);
    await s.r.clock.advance(5 * MINUTE);
    await s.tick();
    expect(s.told('flow-stalled')).toHaveLength(1);
  });
});
