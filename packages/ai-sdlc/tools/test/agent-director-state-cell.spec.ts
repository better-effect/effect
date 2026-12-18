import { describe, expect, it } from '@rstest/core';
import type { StateError } from '../agent-director/src/errors.ts';
import { patchSlot, stateCell } from '../agent-director/src/state-cell.ts';
import { fakeFiles } from './support/agent-director/fake-files.ts';
import { sampleSlot, sampleState } from './support/agent-director/fixtures.ts';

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
    if (failed.kind === 'failure') {
      const error: StateError = failed.error;
      expect(error.name).toBe('StateError');
    }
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
