import { op, settle } from '@better-effect/kernel';
import type { Clock, Op, Result, Scope } from '@better-effect/kernel';
import type { StateError, EndReason } from '@better-effect/zf-model';
import type { LoopContext, LoopDeps, LoopMemory } from './loop-context.ts';
import { runControlsOf } from './loop-memory.ts';
import { KILL_GRACE_MS, TICK_MS } from '@better-effect/zf-model';
import type { EndReport, LiveClaim, RunControls } from './steps.ts';

const DEFECT_CAUSE = 100;
const PIPE_GRACE_MS = 600;
export const SETTLE_LIMIT_MS = 30_000;
export const ABORT_WAIT_MS = KILL_GRACE_MS + PIPE_GRACE_MS;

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

async function raced(
  memory: LoopMemory,
  clock: Clock,
  waiting: Promise<unknown>,
  ms: number,
): Promise<void> {
  const nap = memory.spawn(
    op('loop-settle-nap')(async (task) => {
      await clock.sleep(ms, { signal: task.signal });
    }),
  );
  await Promise.race([waiting, nap.done]);
  nap.abort('settled');
  await nap.done;
}

export async function settleWithin(
  memory: LoopMemory,
  clock: Clock,
  ms: number,
): Promise<readonly string[]> {
  const live = [...memory.tasks.values()];
  if (live.length === 0) return [];
  await raced(memory, clock, Promise.allSettled(live.map(async (task) => task.done)), ms);
  return [...memory.tasks.keys()];
}

async function stopStartBeat(memory: LoopMemory, clock: Clock): Promise<void> {
  const beat = memory.startBeat.task;
  if (beat === undefined) return;
  beat.abort('end');
  await raced(memory, clock, beat.done, KILL_GRACE_MS);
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
    const { clock, log } = context.deps;
    await stopStartBeat(memory, clock);
    const running = await settleWithin(memory, clock, SETTLE_LIMIT_MS);
    if (running.length > 0) {
      abortTasks(memory, 'end');
      const left = await settleWithin(memory, clock, ABORT_WAIT_MS);
      if (left.length > 0) log.event({ event: 'tasks-left', detail: { keys: [...left] } });
    }
    return task.use(
      context.steps.endAll({
        reason,
        ledger: memory.ledger,
        live,
        runs: controlsOf(memory),
        usageUnknown: memory.usageUnknown.size,
      }),
    );
  });
}
