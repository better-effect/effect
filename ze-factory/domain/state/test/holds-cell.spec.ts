import { describe, expect, it } from '@rstest/core';
import { holdLifted, startedHold } from '@better-effect/zf-model';
import type { HoldPolicy } from '@better-effect/zf-model';
import { fakeFiles, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { holdsOf, parkSlot, unparkSlot, updateHolds } from '../src/holds-cell.ts';
import { stateCell } from '../src/state-cell.ts';

const NOW = Date.parse('2026-12-22T10:00:00Z');
const POLICY: HoldPolicy = Object.freeze({ baseMs: 900_000, maxMs: 14_400_000 });
const SECOND = 'mbp-worker-2';

function twoSlotState(): ReturnType<typeof sampleState> {
  return sampleState({
    slots: [sampleSlot(), sampleSlot({ slot: SECOND, agentId: 'octo/mbp/mbp-worker-2' })],
  });
}

function parkInput(slot: string): Parameters<typeof parkSlot>[1] {
  return { slot, cause: 'start-screen', evidence: 'a new screen', now: NOW, policy: POLICY };
}

describe('holds cell: unit tests generated from this BDD description: Given a state cell with slots and hold records, When a breaker updates the holds, parks a slot or unparks it, Then the hold list and the session of the slot change in one write, a no-change update writes nothing, and a failed write keeps the old state', () => {
  it('[ADDG-01] a state with no holds has an empty list, and a state with holds gives them (valid)', () => {
    const records = startedHold([], {
      scope: 'runner',
      cause: 'tracker-down',
      evidence: 'x',
      now: NOW,
      policy: POLICY,
    });
    expect(holdsOf(sampleState())).toStrictEqual([]);
    expect(holdsOf(sampleState({ holds: records }))).toBe(records);
  });

  it('[ADDG-02] updateHolds writes the new list once and keeps the rest of the state (valid)', async () => {
    const files = fakeFiles();
    const cell = stateCell(files.state, twoSlotState());
    const result = await updateHolds(cell, (holds) =>
      startedHold(holds, {
        scope: 'runner',
        cause: 'credentials',
        evidence: 'bad token',
        now: NOW,
        policy: POLICY,
      }),
    )({});
    expect(result.kind).toBe('ok');
    expect(holdsOf(cell.get()).map((record) => record.cause)).toStrictEqual(['credentials']);
    expect(cell.get().slots).toHaveLength(2);
    expect(files.written).toHaveLength(1);
  });

  it('[ADDG-03] updateHolds writes nothing when the function returns the same list, also on a state with no holds key (exceptional)', async () => {
    const files = fakeFiles();
    const initial = twoSlotState();
    const cell = stateCell(files.state, initial);
    const result = await updateHolds(cell, (holds) => holds)({});
    const lifted = await updateHolds(cell, (holds) =>
      holdLifted(holds, { scope: 'runner', cause: 'disk-low' }),
    )({});
    expect([result.kind, lifted.kind]).toStrictEqual(['ok', 'ok']);
    expect(cell.get()).toBe(initial);
    expect(files.written).toHaveLength(0);
  });

  it('[ADDG-04] parkSlot sets the session to needs-person and starts the slot record in one write, and an unknown slot changes nothing (valid, invalid)', async () => {
    const files = fakeFiles();
    const cell = stateCell(files.state, twoSlotState());
    const result = await parkSlot(cell, parkInput(SECOND))({});
    expect(result.kind).toBe('ok');
    expect(cell.get().slots.map((slot) => slot.session.state)).toStrictEqual([
      'ready',
      'needs-person',
    ]);
    expect(holdsOf(cell.get()).map((record) => [record.scope, record.cause])).toStrictEqual([
      [`slot:${SECOND}`, 'start-screen'],
    ]);
    expect(files.written).toHaveLength(1);
    const before = cell.get();
    const unknown = await parkSlot(cell, parkInput('nobody'))({});
    expect(unknown.kind).toBe('ok');
    expect(cell.get()).toBe(before);
    expect(files.written).toHaveLength(1);
  });

  it('[ADDG-05] unparkSlot removes every record of the slot, keeps the other records and sets the session, and a failed write keeps the old state (valid, exceptional)', async () => {
    const files = fakeFiles();
    const cell = stateCell(files.state, twoSlotState());
    await parkSlot(cell, parkInput('mbp-worker-1'))({});
    await parkSlot(cell, { ...parkInput(SECOND), cause: 'harness-no-exit' })({});
    await updateHolds(cell, (holds) =>
      startedHold(holds, {
        scope: 'slot:mbp-worker-1',
        cause: 'model-failures',
        evidence: 'three',
        now: NOW,
        policy: POLICY,
      }),
    )({});
    files.failNextWrite();
    const before = cell.get();
    const failed = await unparkSlot(cell, { slot: 'mbp-worker-1', session: 'not-started' })({});
    expect(failed.kind).toBe('failure');
    expect(cell.get()).toBe(before);
    const result = await unparkSlot(cell, { slot: 'mbp-worker-1', session: 'cleared' })({});
    expect(result.kind).toBe('ok');
    expect(holdsOf(cell.get()).map((record) => record.scope)).toStrictEqual([`slot:${SECOND}`]);
    expect(cell.get().slots.map((slot) => slot.session.state)).toStrictEqual([
      'cleared',
      'needs-person',
    ]);
  });
});
