import { ok } from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { patchSlot, stateCell } from '../src/state-cell.ts';
import { fakeFiles, sampleSlot, sampleState } from '@better-effect/zf-testkit';

const SECOND = 'mbp-worker-2';

function twoSlotState(): ReturnType<typeof sampleState> {
  return sampleState({
    slots: [sampleSlot(), sampleSlot({ slot: SECOND, agentId: 'octo/mbp/mbp-worker-2' })],
  });
}

function runsDone(state: ReturnType<typeof sampleState>): readonly number[] {
  return state.slots.map((slot) => slot.runsDone);
}

describe('state cell: unit tests generated from this BDD description: Given a cell on a fake store, When two slots update it at once, Then both changes are kept, writes run in call order, and a failed write keeps the old state', () => {
  it('[ADSC-01] two parallel updates are both kept, and the writes follow the call order', async () => {
    const files = fakeFiles();
    const cell = stateCell(files.state, twoSlotState());
    const [first, second] = await Promise.all([
      patchSlot(cell, 'mbp-worker-1', (slot) => ({ ...slot, runsDone: 1 }))({}),
      patchSlot(cell, SECOND, (slot) => ({ ...slot, runsDone: 2 }))({}),
    ]);
    expect([first.kind, second.kind]).toStrictEqual(['ok', 'ok']);
    expect(runsDone(cell.get())).toStrictEqual([1, 2]);
    expect(files.written.map(runsDone)).toStrictEqual([
      [1, 0],
      [1, 2],
    ]);
  });

  it('[ADSC-02] patchSlot changes one slot and leaves the other alone', async () => {
    const files = fakeFiles();
    const cell = stateCell(files.state, twoSlotState());
    const result = await patchSlot(cell, SECOND, (slot) => ({ ...slot, phase: 'claimed' }))({});
    expect(result.kind).toBe('ok');
    expect(cell.get().slots.map((slot) => slot.phase)).toStrictEqual(['free', 'claimed']);
  });

  it('[ADSC-03] patchSlot of an unknown slot leaves the state as it is and writes nothing', async () => {
    const files = fakeFiles();
    const initial = twoSlotState();
    const cell = stateCell(files.state, initial);
    const result = await patchSlot(cell, 'nobody', (slot) => ({ ...slot, runsDone: 9 }))({});
    expect(result.kind).toBe('ok');
    expect(cell.get()).toBe(initial);
    expect(files.written).toHaveLength(0);
  });

  it('[ADSC-04] a failed write is a StateError, keeps the old state, and the next update works', async () => {
    const files = fakeFiles();
    const initial = twoSlotState();
    const cell = stateCell(files.state, initial);
    files.failNextWrite();
    const failed = await patchSlot(cell, 'mbp-worker-1', (slot) => ({ ...slot, runsDone: 5 }))({});
    expect(failed.kind).toBe('failure');
    ok(failed.kind === 'failure');
    const error: StateError = failed.error;
    expect(error.name).toBe('StateError');
    expect(cell.get()).toBe(initial);
    const next = await patchSlot(cell, 'mbp-worker-1', (slot) => ({ ...slot, runsDone: 6 }))({});
    expect(next.kind).toBe('ok');
    expect(runsDone(cell.get())).toStrictEqual([6, 0]);
  });

  it('[ADSC-05] an update function gets the newest state, also when it runs behind another update', async () => {
    const files = fakeFiles();
    const cell = stateCell(files.state, twoSlotState());
    const seen: number[] = [];
    await Promise.all([
      cell.update((state) => ({ ...state, counters: { ...state.counters, runs: 1 } }))({}),
      cell.update((state) => {
        seen.push(state.counters.runs);
        return { ...state, counters: { ...state.counters, runs: state.counters.runs + 1 } };
      })({}),
    ]);
    expect(seen).toStrictEqual([1]);
    expect(cell.get().counters.runs).toBe(2);
  });
});

describe('state cell health: unit tests generated from this BDD description: Given a cell that keeps its value when a write fails, When a write fails and later writes work, Then the cell reports unwritten with the first time and the error, keeps the new value in memory, reports ok after the next good write, and a strict cell fails as before', () => {
  it('[ADDG-06] a failed write keeps the new value in memory and reports unwritten with the error and the first time (valid)', async () => {
    const files = fakeFiles();
    let at = 1000;
    const cell = stateCell(files.state, twoSlotState(), {
      keepOnFailure: true,
      clock: () => {
        at += 1;
        return at;
      },
    });
    files.failAllWrites(true);
    const first = await patchSlot(cell, 'mbp-worker-1', (slot) => ({ ...slot, runsDone: 5 }))({});
    const second = await patchSlot(cell, 'mbp-worker-1', (slot) => ({ ...slot, runsDone: 6 }))({});
    expect([first.kind, second.kind]).toStrictEqual(['ok', 'ok']);
    expect(runsDone(cell.get())).toStrictEqual([6, 0]);
    const health = cell.health();
    expect(health.kind).toBe('unwritten');
    expect(health.kind === 'unwritten' ? health.since : 0).toBe(1001);
    expect(health.kind === 'unwritten' ? health.error : '').toContain('fake state write failed');
  });

  it('[ADDG-07] the next good write reports ok and writes the whole state (valid)', async () => {
    const files = fakeFiles();
    const cell = stateCell(files.state, twoSlotState(), { keepOnFailure: true });
    files.failNextWrite();
    await patchSlot(cell, 'mbp-worker-1', (slot) => ({ ...slot, runsDone: 5 }))({});
    expect(cell.health().kind).toBe('unwritten');
    await patchSlot(cell, SECOND, (slot) => ({ ...slot, runsDone: 2 }))({});
    expect(cell.health()).toStrictEqual({ kind: 'ok' });
    expect(files.written.map(runsDone)).toStrictEqual([[5, 2]]);
  });

  it('[ADDG-08] a cell without the option fails the write as before and keeps the old state and reports ok (invalid)', async () => {
    const files = fakeFiles();
    const initial = twoSlotState();
    const cell = stateCell(files.state, initial);
    files.failNextWrite();
    const failed = await patchSlot(cell, 'mbp-worker-1', (slot) => ({ ...slot, runsDone: 5 }))({});
    expect(failed.kind).toBe('failure');
    expect(cell.get()).toBe(initial);
    expect(cell.health()).toStrictEqual({ kind: 'ok' });
  });

  it('[ADDG-09] a write that throws a defect is kept in memory and reported as unwritten (exceptional)', async () => {
    const store = { ...fakeFiles().state, write: () => panic(new Error('the disk fell off')) };
    const cell = stateCell(store, twoSlotState(), { keepOnFailure: true });
    const result = await patchSlot(cell, 'mbp-worker-1', (slot) => ({ ...slot, runsDone: 3 }))({});
    expect(result.kind).toBe('ok');
    expect(runsDone(cell.get())).toStrictEqual([3, 0]);
    const health = cell.health();
    expect(health.kind === 'unwritten' ? health.error : '').toContain('the disk fell off');
  });
});
