import { op, settle } from '@better-effect/kernel';
import type { Op, Result, Scope } from '@better-effect/kernel';
import type { StateError, EndReason } from '@better-effect/zf-model';
import type { LoopContext, LoopDeps, LoopMemory } from './loop-context.ts';
import { runControlsOf } from './loop-memory.ts';
import { TICK_MS } from '@better-effect/zf-model';
import type { EndReport, LiveClaim, RunControls } from './steps.ts';

const DEFECT_CAUSE = 100;

export function countOf(deps: LoopDeps): number {
  const counts = deps.signals.counts();
  return counts.sigint + counts.sigterm;
}

export function controlsOf(memory: LoopMemory): RunControls {
  return runControlsOf(memory);
}

function failureOf(result: Result<void, StateError>): string | undefined {
  switch (result.kind) {
    case 'ok':
    case 'aborted':
    case 'defect':
      return undefined;
    case 'failure':
      return result.error.message;
    default:
      return result satisfies never;
  }
}

function defectOf(result: Result<void, StateError>): string | undefined {
  return result.kind === 'defect' ? String(result.defect) : undefined;
}

function contained(key: string, defect: string, memory: LoopMemory, context: LoopContext): void {
  const runID = context.cell.get().slots.find((slot) => slot.slot === key)?.run?.runId ?? key;
  const seen = memory.defects.get(runID) ?? 0;
  memory.defects.set(runID, seen + 1);
  context.deps.log.event({ slot: key, runId: runID, event: 'slot-defect', detail: { defect } });
  if (seen === 0 && context.cell.get().slots.some((slot) => slot.slot === key)) {
    memory.defected.set(key, defect.slice(0, DEFECT_CAUSE));
  } else {
    memory.fault = `${key}: ${defect}`;
  }
}

function guarded(
  key: string,
  step: Op<void, StateError>,
  memory: LoopMemory,
  context: LoopContext,
): Op<void> {
  return op(`guard-${key}`)(async (task) => {
    const result = await task.use(settle(step));
    const fault = failureOf(result);
    if (fault !== undefined) memory.fault = `${key}: ${fault}`;
    const defect = defectOf(result);
    if (defect !== undefined) contained(key, defect, memory, context);
    memory.tasks.delete(key);
  });
}

export function spawnerOf(
  scope: Scope<never, object>,
  memory: LoopMemory,
  context: LoopContext,
): (key: string, step: Op<void, StateError>) => void {
  memory.spawn = (work) => scope.spawn(work);
  return (key, step) => {
    memory.tasks.set(key, scope.spawn(guarded(key, step, memory, context)));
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
      context.steps.endAll({
        reason,
        ledger: memory.ledger,
        live,
        runs: controlsOf(memory),
        usageUnknown: memory.usageUnknown.size,
        ...(reason === 'cap' && memory.signal.cap ? { cap: memory.signal.cap } : {}),
      }),
    );
  });
}
