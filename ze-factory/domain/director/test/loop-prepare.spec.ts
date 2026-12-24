import { run, op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock, StateError } from '@better-effect/zf-model';
import type { SlotRecord } from '@better-effect/zf-model';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import {
  fakeSessionHost,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import type { Steps } from '../src/steps.ts';
import { stepsOf } from '../src/wiring.ts';
import { build, claimOnce, drive } from './support/drive.ts';
import { testDeps, testHeavy } from './support/context.ts';
import { done } from './support/quiet-steps.ts';

type ClearInput = Parameters<Steps['clearIfUsed']>[0];

const SERVER = 'server-1';
const SLOT = sampleSlot().slot;

function usedSlot(attempts: number, state: 'used' | 'ready' = 'used'): SlotRecord {
  return sampleSlot({
    session: { state, clearedAt: null, startedIn: SERVER, lastTryAt: null },
    run: sampleRun({ promptAttempts: attempts }),
  });
}

function wiredSteps(slot: SlotRecord) {
  const state = sampleState({ slots: [slot], coreId: SERVER });
  const base = testDeps({ state });
  const core = fakeSessionHost({
    coreId: SERVER,
    agents: [{ name: SLOT, address: 't1', kind: 'claude', status: 'idle', turn: 0 }],
  });
  const context: WiringContext = {
    plan: base.plan,
    deps: { ...base.deps, core: () => core },
    core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge({}),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  return { steps: stepsOf(context), cell: base.cell, core };
}

const INPUT: ClearInput = { slot: SLOT, next: undefined, coreId: SERVER };

describe('early clear: unit tests generated from this BDD description: Given a claimed slot whose session was used by a run before, When the order of the new run is prepared, Then the clear of the old session runs at the same time as the prepare, a failed clear never stops the prepare, and the wiring clears only a used session of a run that took no prompt', () => {
  it('[ADHK-30] the clear of the slot starts while the prepare of the order is still running (valid)', async () => {
    const seen: ClearInput[] = [];
    let cleared = false;
    const claim = sampleClaimed();
    const parts = build({
      claimForFreeSlots: claimOnce(claim),
      clearIfUsed: (input) => {
        seen.push(input);
        cleared = true;
        return done('cleared' as const);
      },
      prepareOrder: () =>
        op('slow-prepare')(async (task) => {
          await parts.deps.clock.sleep(30_000, { signal: task.signal });
          return { kind: 'stopped' as const, worktree: undefined };
        }),
    });
    const driven = drive(parts);
    expect(await driven.until(() => cleared)).toBe(true);
    expect(seen.map((input) => input.slot)).toStrictEqual([claim.slot]);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADHK-31] the prepare starts while a slow clear is still waiting (valid)', async () => {
    let prepared = false;
    let clearWaiting = false;
    const parts = build({
      claimForFreeSlots: claimOnce(sampleClaimed()),
      clearIfUsed: () =>
        op<{ errors: StateError }>('slow-clear')(async (task) => {
          clearWaiting = true;
          await parts.deps.clock.sleep(600_000, { signal: task.signal });
          return 'cleared' as const;
        }),
      prepareOrder: () => {
        prepared = true;
        return done({ kind: 'stopped' as const, worktree: undefined });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => prepared)).toBe(true);
    expect(clearWaiting).toBe(true);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADHK-32] a failed clear does not stop the prepare, and the loop goes on (exceptional)', async () => {
    let prepared = false;
    const parts = build({
      claimForFreeSlots: claimOnce(sampleClaimed()),
      clearIfUsed: () =>
        op<{ errors: StateError }>('broken-clear')(async (task) =>
          Promise.resolve(
            task.fail(new StateError({ message: 'clear broke', file: 'x', problems: ['x'] })),
          ),
        ),
      prepareOrder: () => {
        prepared = true;
        return done({ kind: 'stopped' as const, worktree: undefined });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => prepared)).toBe(true);
    await driven.tick();
    expect(driven.failure()).toBeUndefined();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADHK-33] the wiring keeps a session that is not used and a used session whose run took a prompt (invalid)', async () => {
    const fresh = wiredSteps(usedSlot(0, 'ready'));
    const freshResult = await run(fresh.steps.clearIfUsed(INPUT));
    expect(freshResult.kind === 'ok' ? freshResult.value : freshResult.kind).toBe('kept');
    const prompted = wiredSteps(usedSlot(1));
    const promptedResult = await run(prompted.steps.clearIfUsed(INPUT));
    expect(promptedResult.kind === 'ok' ? promptedResult.value : promptedResult.kind).toBe('kept');
    expect(prompted.cell.get().slots[0]?.session.state).toBe('used');
    expect(prompted.core.calls.filter((call) => call.method === 'keys')).toStrictEqual([]);
  });

  it('[ADHK-34] the wiring clears a used session of a run that took no prompt with the exit keys of the harness (valid)', async () => {
    const rig = wiredSteps(usedSlot(0));
    const result = await run(rig.steps.clearIfUsed(INPUT));
    expect(result.kind === 'ok' ? result.value : result.kind).toBe('cleared');
    expect(rig.cell.get().slots[0]?.session.state).toBe('cleared');
    expect(rig.core.calls.filter((call) => call.method === 'keys')).toHaveLength(1);
  });

  it('[ADHK-35] a slot that is not in the state is kept (exceptional)', async () => {
    const rig = wiredSteps(usedSlot(0));
    const result = await run(rig.steps.clearIfUsed({ ...INPUT, slot: 'unknown-slot' }));
    expect(result.kind === 'ok' ? result.value : result.kind).toBe('kept');
  });
});
