import { describe, expect, it } from '@rstest/core';
import { sampleConfig, sampleKnowledge, sampleSlot, sampleState } from '@better-effect/zf-testkit';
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

function startedBy(count: number, maxWorkers: number | undefined): readonly string[] {
  const base = testDeps({
    state: runningSlots(count),
    ...(maxWorkers === undefined ? {} : { plan: { config: { ...sampleConfig(), maxWorkers } } }),
  });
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

describe('loop work limit: unit tests generated from this BDD description: Given worker slots that all need a task and a config with maxWorkers, When the loop launches the work of a tick, Then it keeps at most maxWorkers tasks, 10 when the config says nothing, and a smaller number when the config says so', () => {
  it('[ADWL-01] twelve running slots with the default config start ten tasks (valid)', () => {
    expect(startedBy(12, undefined)).toHaveLength(10);
  });

  it('[ADWL-02] maxWorkers 9 starts nine tasks and maxWorkers 16 starts all twelve (valid)', () => {
    expect(startedBy(12, 9)).toHaveLength(9);
    expect(startedBy(12, 16)).toHaveLength(12);
  });

  it('[ADWL-03] maxWorkers 1 starts one task and no slots start none (exceptional)', () => {
    expect(startedBy(3, 1)).toStrictEqual(['mbp-worker-1']);
    expect(startedBy(0, 1)).toStrictEqual([]);
  });
});
