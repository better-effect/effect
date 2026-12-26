import { timeout } from '@better-effect/core';
import { op, settle, settleSync } from '@better-effect/kernel';
import type { Clock, Op, Scope, Task } from '@better-effect/kernel';
import type { StateError, EndReason } from '@better-effect/zf-model';
import type { LoopContext, LoopDeps, LoopMemory } from './loop-context.ts';
import { contain, problemOf } from './loop-contain.ts';
import { tracedSlot, tracedTask } from './traced.ts';
import { runControlsOf } from './loop-memory.ts';
import { endMeter, runIDOf, startMeter } from './loop-meter.ts';
import { KILL_GRACE_MS, TICK_MS } from '@better-effect/zf-model';
import { WAKE_GAP_MS } from './wake.ts';
import type { Wake } from './wake.ts';
import { keepJobs } from './stop-seams.ts';
import { HURRY_STEP_MS, liveClaimLine, runTable } from './stop-policy.ts';
import type { EndReport, LiveClaim, RunControls } from './steps.ts';

const PIPE_GRACE_MS = 600;
export const SETTLE_LIMIT_MS = 30_000;
export const ABORT_WAIT_MS = KILL_GRACE_MS + PIPE_GRACE_MS;
export const HURRY_END_MS = 20_000;
const HURRY_ABORT_WAIT_MS = 2_000;

export function countOf(deps: LoopDeps): number {
  const counts = deps.signals.counts();
  return counts.sigint + counts.sigterm;
}

export function controlsOf(memory: LoopMemory): RunControls {
  return runControlsOf(memory);
}

function guarded(
  key: string,
  step: Op<void, StateError>,
  memory: LoopMemory,
  context: LoopContext,
): Op<void> {
  return op(`guard-${key}`)(async (task) => {
    const runID = runIDOf(context, key);
    const meter = startMeter(context, memory, key);
    const work = tracedSlot(context, { key, runID }, step);
    const problem = problemOf(await task.use(settle(work)));
    endMeter(context, memory, key, { meter, runID });
    if (problem !== undefined) await task.use(contain(key, problem, memory, context));
    memory.tasks.delete(key);
    memory.afterTask(key, runID !== undefined);
  });
}

export function spawnerOf(
  scope: Scope<never, object>,
  memory: LoopMemory,
  context: LoopContext,
): (key: string, step: Op<void, StateError>) => void {
  memory.spawn = (work) => scope.spawn(tracedTask(context, work));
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
  const live = [
    ...memory.tasks.values(),
    ...(memory.claimTask === undefined ? [] : [memory.claimTask]),
  ];
  if (live.length === 0) return [];
  await raced(memory, clock, Promise.allSettled(live.map(async (task) => task.done)), ms);
  return [...memory.tasks.keys(), ...(memory.claimTask === undefined ? [] : ['claim'])];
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

function napOf(scope: Scope<never, object>, clock: Clock, ms: number): Task<void, never> {
  return scope.spawn(
    op('loop-nap')(async (task) => {
      await clock.sleep(ms, { signal: task.signal });
    }),
  );
}

export interface NapInput {
  readonly wake?: Wake;
  readonly tickAt?: number | undefined;
}

export function timeOf(clock: Clock): number | undefined {
  const read = settleSync(() => clock.now());
  return read.kind === 'ok' ? read.value : undefined;
}

function gapOf(clock: Clock, tickAt: number | undefined): number {
  const now = timeOf(clock);
  if (tickAt === undefined || now === undefined) return WAKE_GAP_MS;
  return Math.min(WAKE_GAP_MS, Math.max(0, tickAt + WAKE_GAP_MS - now));
}

export function nextTick(
  scope: Scope<never, object>,
  deps: Pick<LoopDeps, 'clock' | 'signals'>,
  input: NapInput = {},
): Op<void> {
  return op('loop-next-tick')(async () => {
    const { wake } = input;
    const { clock } = deps;
    const nap = napOf(scope, clock, TICK_MS);
    const ended = Promise.race([nap.done, deps.signals.arrival()]);
    await (wake === undefined ? ended : Promise.race([ended, wake.arrival()]));
    const left = wake?.take() === true ? gapOf(clock, input.tickAt) : 0;
    if (left > 0) {
      const gap = napOf(scope, clock, left);
      await Promise.race([ended, gap.done]);
      gap.abort('wake');
      await gap.done;
    }
    nap.abort('wake');
    await nap.done;
  });
}

async function awaitTasks(context: LoopContext, memory: LoopMemory, hurry: boolean): Promise<void> {
  const { clock, log } = context.deps;
  const running = await settleWithin(memory, clock, hurry ? KILL_GRACE_MS : SETTLE_LIMIT_MS);
  if (running.length === 0) return;
  abortTasks(memory, 'end');
  memory.claimTask?.abort('end');
  const left = await settleWithin(memory, clock, hurry ? HURRY_ABORT_WAIT_MS : ABORT_WAIT_MS);
  if (left.length > 0) log.event({ event: 'tasks-left', detail: { keys: [...left] } });
}

function hurriedEnd(
  memory: LoopMemory,
  live: readonly LiveClaim[],
  log: LoopDeps['log'],
): EndReport {
  log.event({ event: 'end-cut', detail: { limitMs: HURRY_END_MS } });
  return {
    exit: 130,
    endPosted: false,
    lines: [...runTable(memory.ledger), ...live.map(liveClaimLine)],
  };
}

export function finishAll(
  context: LoopContext,
  memory: LoopMemory,
  reason: EndReason,
  live: readonly LiveClaim[],
  hurry = false,
): Op<EndReport> {
  return op('loop-end-all')(async (task) => {
    const { clock, log } = context.deps;
    const startedAt = clock.now();
    keepJobs(context.deps, reason);
    await stopStartBeat(memory, clock);
    await awaitTasks(context, memory, hurry);
    const ending = context.steps.endAll({
      reason,
      ledger: memory.ledger,
      live,
      runs: controlsOf(memory),
      usageUnknown: memory.usageUnknown.size,
      ...(memory.ledgerCounts.size === 0 ? {} : { counts: memory.ledgerCounts }),
      ...(hurry ? { hurry } : {}),
      ...(reason === 'cap' && memory.signal.cap ? { cap: memory.signal.cap } : {}),
    });
    if (!hurry) return task.use(ending);
    const cut = await task.use(
      settle(timeout(ending, Math.max(HURRY_STEP_MS, HURRY_END_MS - (clock.now() - startedAt)))),
    );
    return cut.kind === 'ok' ? cut.value : hurriedEnd(memory, live, log);
  });
}
