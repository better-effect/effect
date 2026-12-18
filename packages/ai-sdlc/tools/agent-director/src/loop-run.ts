import { op, settle } from '@better-effect/kernel';
import type { Op, Result, Scope } from '@better-effect/kernel';
import type { StateError } from './errors.ts';
import type { LoopContext, LoopDeps, LoopMemory } from './loop-context.ts';
import { TICK_MS } from './model.ts';
import type { EndReason } from './model.ts';
import type { EndReport, LiveClaim, RunControls } from './steps.ts';

export function controlsOf(memory: LoopMemory): RunControls {
  return {
    abortOf: (slot) => memory.tasks.get(slot),
    beatOf: (slot) => memory.beats.get(slot),
  };
}

function describe(result: Result<void, StateError>): string | undefined {
  switch (result.kind) {
    case 'ok':
    case 'aborted':
      return undefined;
    case 'failure':
      return result.error.message;
    case 'defect':
      return String(result.defect);
    default:
      return result satisfies never;
  }
}

function guarded(key: string, step: Op<void, StateError>, memory: LoopMemory): Op<void> {
  return op(`guard-${key}`)(async (task) => {
    const result = await task.use(settle(step));
    const fault = describe(result);
    if (fault !== undefined) memory.fault = `${key}: ${fault}`;
    memory.tasks.delete(key);
  });
}

export function spawnerOf(
  scope: Scope<never, object>,
  memory: LoopMemory,
): (key: string, step: Op<void, StateError>) => void {
  return (key, step) => {
    memory.tasks.set(key, scope.spawn(guarded(key, step, memory)));
  };
}

export async function settleTasks(memory: LoopMemory): Promise<void> {
  await Promise.allSettled([...memory.tasks.values()].map(async (task) => task.done));
}

export function abortTasks(memory: LoopMemory, why: string): void {
  for (const task of memory.tasks.values()) task.abort(why);
}

export function nextTick(scope: Scope<never, object>, deps: LoopDeps): Op<void> {
  return op('loop-next-tick')(async () => {
    const nap = scope.spawn(
      op('loop-nap')(async (task) => {
        await deps.clock.sleep(TICK_MS, { signal: task.signal });
      }),
    );
    await Promise.race([nap.done, deps.signals.arrival()]);
    nap.abort('wake');
    await nap.done;
  });
}

export function finishAll(
  context: LoopContext,
  memory: LoopMemory,
  reason: EndReason,
  live: readonly LiveClaim[],
): Op<EndReport> {
  return op('loop-end-all')(async (task) => {
    await settleTasks(memory);
    return task.use(
      context.steps.endAll({ reason, ledger: memory.ledger, live, runs: controlsOf(memory) }),
    );
  });
}
