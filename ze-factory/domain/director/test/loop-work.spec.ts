import { describe, expect, it } from '@rstest/core';
import { sampleKnowledge, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { Result, Task } from '@better-effect/kernel';
import { newMemory } from '../src/loop-context.ts';
import type { LoopContext } from '../src/loop-context.ts';
import { launchWork } from '../src/loop-work.ts';
import { quietSteps } from './support/quiet-steps.ts';
import { testDeps } from './support/context.ts';

function runningSlots(count: number): ReturnType<typeof sampleState> {
  return sampleState({
    slots: Array.from({ length: count }, (_unused, at) =>
      sampleSlot({
        slot: `mbp-worker-${String(at + 1)}`,
        agentId: `octo/mbp/mbp-worker-${String(at + 1)}`,
        phase: 'running',
      }),
    ),
  });
}

function startedBy(count: number): readonly string[] {
  const base = testDeps({ state: runningSlots(count) });
  const context: LoopContext = {
    deps: { ...base.deps, steps: () => quietSteps() },
    plan: base.plan,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    steps: quietSteps(),
  };
  const memory = newMemory();
  const started: string[] = [];
  const task: Task<void, never> = {
    done: Promise.withResolvers<Result<void, never>>().promise,
    abort: () => undefined,
  };
  memory.start = (slot) => {
    started.push(slot);
    memory.tasks.set(slot, task);
  };
  launchWork(context, memory);
  return started;
}

describe('loop work without a limit: unit tests generated from this BDD description: Given worker slots that all need a task, When the loop launches the work of a tick, Then each slot gets a task, whatever the count of slots', () => {
  it('[ADWL-01] twelve running slots start twelve tasks (valid)', () => {
    expect(startedBy(12)).toHaveLength(12);
  });

  it('[ADWL-02] forty running slots start forty tasks, in the order of the slots (valid)', () => {
    const started = startedBy(40);
    expect(started).toHaveLength(40);
    expect(started[0]).toBe('mbp-worker-1');
    expect(started[39]).toBe('mbp-worker-40');
  });

  it('[ADWL-03] one slot starts one task and no slots start none (exceptional)', () => {
    expect(startedBy(1)).toStrictEqual(['mbp-worker-1']);
    expect(startedBy(0)).toStrictEqual([]);
  });
});
