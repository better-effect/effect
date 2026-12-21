import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { patchSlot } from '@better-effect/zf-state/internal/state-cell.ts';
import { testDeps } from './support/context.ts';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { fakeSteps } from './support/fake-steps.ts';

async function go<A, E>(operation: Op<A, E>): Promise<Result<A, E>> {
  return operation({});
}

async function value<A, E>(operation: Op<A, E>): Promise<A> {
  const result = await go(operation);
  return result.kind === 'ok' ? result.value : panic(result);
}

describe('director fakes: unit tests generated from this BDD description: Given the test dependencies and the fake steps of the director, When they are used, Then the cell keeps two parallel slot updates and an unset hook of fakeSteps fails with its name', () => {
  it('[ADFK-14] the cell of testDeps keeps two parallel slot updates', async () => {
    const state = sampleState({
      slots: [sampleSlot(), sampleSlot({ slot: 'mbp-worker-2', agentId: 'octo/mbp/mbp-worker-2' })],
    });
    const parts = testDeps({ state });
    await Promise.all([
      value(patchSlot(parts.cell, 'mbp-worker-1', (slot) => ({ ...slot, runsDone: 1 }))),
      value(patchSlot(parts.cell, 'mbp-worker-2', (slot) => ({ ...slot, runsDone: 2 }))),
    ]);
    expect(parts.cell.get().slots.map((slot) => slot.runsDone)).toStrictEqual([1, 2]);
    expect(parts.files.written).toHaveLength(2);
    expect(parts.deps.core(['hc'])).toBe(parts.core);
  });

  it('[ADFK-17] an unset hook of fakeSteps fails with its name and a set hook is recorded', () => {
    const steps = fakeSteps({ mayLiftHold: () => true });
    expect(steps.mayLiftHold({ hold: null, teamStop: undefined })).toBe(true);
    expect(() => steps.tickJobs({ retiring: [] })).toThrow('fake step tickJobs is not set');
    expect(steps.calls).toStrictEqual(['mayLiftHold', 'tickJobs']);
    expect(Object.keys(steps).filter((key) => key !== 'calls')).toHaveLength(27);
  });
});
