import { describe, expect, it } from '@rstest/core';
import { DEFAULT_TUNING, holdPolicyOf, isoOf, startedHold } from '@better-effect/zf-model';
import type { RunRecord, SeatLine, SlotPhase, SlotRecord } from '@better-effect/zf-model';
import { SAMPLE_TIME, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { samePullSkip } from '../src/candidate-order.ts';
import { claimForFreeSlots } from '../src/candidates.ts';
import { readySlotsOf, seatRoomOf } from '../src/seat-room.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const NOW = SAMPLE_TIME;
const POOLED: Partial<RunRecord> = { pooledAt: isoOf(NOW), claimCommentId: 100 };
const ONE_SEAT: readonly SeatLine[] = [{ seats: 1, spares: 1, slots: ['w1', 'w2'] }];

function free(slot: string, patch: Partial<SlotRecord> = {}): SlotRecord {
  return sampleSlot({ slot, agentId: `octo/mbp/${slot}`, ...patch });
}

function busy(slot: string, phase: SlotPhase, run: Partial<RunRecord> = {}): SlotRecord {
  return free(slot, {
    phase,
    run: sampleRun({ issue: 70, runId: `octo/mbp/${slot}@20261218T090000Z`, ...run }),
  });
}

function roomFor(
  slots: readonly SlotRecord[],
  lines: readonly SeatLine[] | undefined,
): readonly boolean[] {
  const room = seatRoomOf(sampleState({ slots }), lines, NOW);
  return slots.filter((slot) => slot.run === null).map((slot) => room.take(slot.slot));
}

async function claimedBy(rig: CandidateRig, seats?: readonly SeatLine[]) {
  const ports = seats === undefined ? rig.ports : { ...rig.ports, seats };
  const tick = await claimForFreeSlots(ports, { now: rig.clock.now(), exclude: [] })({});
  return tick.kind === 'ok' ? tick.value.claimed.map((each) => [each.slot, each.issue]) : tick.kind;
}

describe('seat room: unit tests generated from this BDD description: Given a line of workers with spare slots, When the claim step asks which free slot may claim, Then a run in the finishing pool holds no seat, so a spare slot claims while the former run is in its gates (STR-01, STR-02), and a run whose session works holds its seat (STR-03); When the pool is full, Then the next finishing run holds its seat (STR-04); When a slot waits for its next pick or is parked, Then it holds its seat, so no spare slot walks the list in its place (STR-05); When no lines are given or a slot is on no line, Then the claim step has no seat limit (STR-06); When a line belongs to the PR of a held run, Then no second slot takes it (STR-07, STR-08)', () => {
  it('only advertises a spare when the working seat has been released', () => {
    const ready = (first: SlotRecord) =>
      readySlotsOf(sampleState({ slots: [first, free('w2')] }), ONE_SEAT, NOW, false);
    expect([...ready(busy('w1', 'running'))]).toEqual([]);
    expect([...ready(busy('w1', 'finishing', POOLED))]).toEqual(['w2']);
  });
  it('[STR-01] a pooled run gives its seat to one spare slot (valid)', () => {
    expect(roomFor([busy('w1', 'finishing', POOLED), free('w2')], ONE_SEAT)).toStrictEqual([true]);
  });

  it('[STR-02] the claim step claims a new item with the spare slot while the pooled run keeps its record (valid)', async () => {
    const slots = [busy('w1', 'finishing', POOLED), free('w2')];
    const rig = candidateRig({ state: sampleState({ slots }), issues: [redIssue(7)] });
    expect(await claimedBy(rig, ONE_SEAT)).toStrictEqual([['w2', 7]]);
    expect(rig.cell.get().slots[0]).toStrictEqual(slots[0]);
  });

  it('[STR-03] a run in any other phase, or one that came back to its session, holds its seat (invalid)', async () => {
    for (const phase of ['claimed', 'ordered', 'launched', 'running'] as const) {
      expect(roomFor([busy('w1', phase, POOLED), free('w2')], ONE_SEAT)).toStrictEqual([false]);
    }
    expect(roomFor([busy('w1', 'finishing'), free('w2')], ONE_SEAT)).toStrictEqual([false]);
    const state = sampleState({
      slots: [busy('w1', 'running', { claimCommentId: 100 }), free('w2')],
    });
    const rig = candidateRig({ state, issues: [redIssue(7)] });
    expect(await claimedBy(rig, ONE_SEAT)).toStrictEqual([]);
    expect(rig.reads.count).toBe(0);
  });

  it('[STR-04] the pool cap holds: with one spare the second pooled run holds the seat (exceptional)', () => {
    const lines = [{ seats: 2, spares: 1, slots: ['w1', 'w2', 'w3', 'w4'] }];
    const pooled = [busy('w1', 'finishing', POOLED), busy('w2', 'finishing', POOLED)];
    expect(roomFor([...pooled, free('w3'), free('w4')], lines)).toStrictEqual([true, false]);
    const full = [{ seats: 1, spares: 1, slots: ['w1', 'w2', 'w3'] }];
    expect(roomFor([...pooled, free('w3')], full)).toStrictEqual([false]);
  });

  it('[STR-05] a slot that waits for its next pick and a parked slot hold their seats (invalid)', () => {
    const waits = free('w1', { nextPickAt: isoOf(NOW + 60_000) });
    const room = seatRoomOf(sampleState({ slots: [waits, free('w2')] }), ONE_SEAT, NOW);
    expect(room.has('w2')).toBe(false);
    const past = free('w1', { nextPickAt: isoOf(NOW - 1) });
    expect(roomFor([past, free('w2')], ONE_SEAT)).toStrictEqual([true, false]);
    const holds = startedHold([], {
      scope: 'slot:w1',
      cause: 'session-pushed',
      evidence: 'x',
      now: NOW,
      policy: holdPolicyOf(DEFAULT_TUNING.breakers, 'slot:w1', 'session-pushed'),
    });
    const parked = sampleState({ slots: [free('w1'), free('w2')], holds });
    expect(seatRoomOf(parked, ONE_SEAT, NOW).has('w2')).toBe(false);
  });

  it('[STR-06] with no lines, and for a slot on no line, there is no limit (valid)', () => {
    const slots = [busy('w1', 'running'), free('w2'), free('w3')];
    expect(roomFor(slots, undefined)).toStrictEqual([true, true]);
    expect(roomFor(slots, ONE_SEAT)).toStrictEqual([false, true]);
  });

  it('[STR-07] a line whose PR a run of another slot holds is skipped as a live claim (exceptional)', () => {
    const line = {
      number: 7,
      state: 'green',
      priority: 'priority:P2',
      pull: 900,
      title: 'item',
      hint: '',
    } as const;
    const state = sampleState({ slots: [busy('w1', 'finishing', { ...POOLED, pull: 900 })] });
    expect(samePullSkip(line, state)).toStrictEqual({
      code: 'live-claim',
      why: 'PR #900 is held by a run of w1',
    });
    expect(samePullSkip({ ...line, pull: 901 }, state)).toBeUndefined();
    expect(samePullSkip({ ...line, pull: undefined }, state)).toBeUndefined();
  });

  it('[STR-08] the issue of a pooled run is not claimed a second time (invalid)', async () => {
    const slots = [busy('w1', 'finishing', { ...POOLED, issue: 7 }), free('w2')];
    const rig = candidateRig({ state: sampleState({ slots }), issues: [redIssue(7)] });
    expect(await claimedBy(rig, ONE_SEAT)).toStrictEqual([]);
  });
});
