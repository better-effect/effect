import { describe, expect, it } from '@rstest/core';
import { sampleKnowledge } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { LoopContext, LoopMemory } from '../src/loop-context.ts';
import { TAIL_RECOVERY_EVERY_MS, TAIL_RECOVERY_KEY, tailRecoveryStep } from '../src/loop-tail.ts';
import type { Steps } from '../src/steps.ts';
import { quietSteps } from './support/quiet-steps.ts';
import { testDeps } from './support/context.ts';

function contextOf(steps: Steps): LoopContext {
  const base = testDeps();
  return {
    deps: { ...base.deps, steps: () => steps },
    plan: base.plan,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    steps,
  };
}

function recording(memory: LoopMemory): string[] {
  const keys: string[] = [];
  memory.start = (key: string) => {
    keys.push(key);
  };
  return keys;
}

function withRecovery(calls: { count: number }): Steps {
  return {
    ...quietSteps(),
    recoverTails: () => async () => {
      calls.count += 1;
      return Promise.resolve({ kind: 'ok' as const, value: 0 });
    },
  };
}

describe('loop tail recovery: unit tests generated from this BDD description: Given a new process with a step that recovers pending tails, When the loop runs its ticks, Then the first tick starts one background task tail-recovery and later ticks start none (FTLL-01); When the steps have no recovery, Then nothing starts (FTLL-02); When a stop signal is set, Then nothing starts (FTLL-03); When a minute has passed, Then the recovery runs again, unless the last one still runs (FTLL-04)', () => {
  it('[FTLL-01] the first tick starts tail-recovery once and the second tick does not (valid)', () => {
    const calls = { count: 0 };
    const context = contextOf(withRecovery(calls));
    const memory = newMemory();
    const keys = recording(memory);
    tailRecoveryStep(context, memory);
    tailRecoveryStep(context, memory);
    expect(keys).toStrictEqual([TAIL_RECOVERY_KEY]);
    expect(memory.tailRecoveryAt).toBeDefined();
  });

  it('[FTLL-02] steps with no recovery start nothing (invalid)', () => {
    const context = contextOf(quietSteps());
    const memory = newMemory();
    const keys = recording(memory);
    tailRecoveryStep(context, memory);
    expect(keys).toStrictEqual([]);
    expect(memory.tailRecoveryAt).toBeUndefined();
  });

  it('[FTLL-03] a stop signal starts nothing (exceptional)', () => {
    const context = contextOf(withRecovery({ count: 0 }));
    const memory = newMemory();
    memory.signal = { kind: 'now', by: 'sigint', reason: 'now', why: 'stop now' };
    const keys = recording(memory);
    tailRecoveryStep(context, memory);
    expect(keys).toStrictEqual([]);
  });

  it('[FTLL-04] the recovery runs again after a minute and not while the last one still runs (valid, invalid)', () => {
    const context = contextOf(withRecovery({ count: 0 }));
    const memory = newMemory();
    const keys = recording(memory);
    tailRecoveryStep(context, memory);
    memory.tailRecoveryAt = context.deps.clock.now() - TAIL_RECOVERY_EVERY_MS;
    const done = Promise.resolve({ kind: 'ok' as const, value: undefined });
    memory.tasks.set(TAIL_RECOVERY_KEY, { done, abort: () => undefined });
    tailRecoveryStep(context, memory);
    expect(keys).toHaveLength(1);
    memory.tasks.clear();
    tailRecoveryStep(context, memory);
    expect(keys).toStrictEqual([TAIL_RECOVERY_KEY, TAIL_RECOVERY_KEY]);
  });
});
