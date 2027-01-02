import type { Op } from '@better-effect/kernel';
import { isNumber, isString } from '@better-effect/kernel/guards';
import { startedAtOf } from '@better-effect/zf-model';
import type { RawAttributes } from '@better-effect/zf-model';
import type { Log, LogEvent, Tracing } from '@better-effect/zf-ports';
import { slotOf } from '@better-effect/zf-state';
import type { LoopContext, LoopMemory } from './loop-context.ts';

const SLOT_TASK = 'slot-task';
const TICK = 'loop-tick';
const CLAIM = 'loop-claim';

export function tracedTask<A>(context: LoopContext, work: Op<A>): Op<A> {
  const { tracing } = context.deps;
  return tracing === undefined
    ? work
    : tracing.root({ name: work.name, inStart: work.name === CLAIM }, work);
}

export function tracedSlot<A, E>(
  context: LoopContext,
  input: { readonly key: string; readonly runID: string | undefined },
  work: Op<A, E>,
): Op<A, E> {
  const { tracing } = context.deps;
  if (tracing === undefined) return work;
  const { key, runID } = input;
  if (runID === undefined) {
    return tracing.root({ name: SLOT_TASK, attributes: () => ({ slot: key }) }, work);
  }
  const run = slotOf(context.cell.get(), key)?.run;
  const attributes = { slot: key, 'run.id': runID, issue: run?.issue, state: run?.state };
  return tracing.run({ runID, name: SLOT_TASK, attributes }, work);
}

export function tickFacts(context: LoopContext, memory: LoopMemory): RawAttributes {
  const { slots } = context.cell.get();
  const busy = slots.filter((record) => record.run !== null).length;
  const depths = context.heavy?.depths?.() ?? [];
  return {
    tick: memory.tick,
    'slots.busy': busy,
    'slots.free': slots.length - busy,
    'loop.lag_ms': memory.tickNote.lagMs,
    children: context.deps.children?.(),
    'heavy.waiting': depths.reduce((sum, depth) => sum + depth.waiting, 0),
  };
}

export function tracedTick<A, E>(
  context: LoopContext,
  memory: LoopMemory,
  work: Op<A, E>,
): Op<A, E> {
  const { tracing } = context.deps;
  if (tracing === undefined) return work;
  return tracing.root({ name: TICK, attributes: () => tickFacts(context, memory) }, work);
}

function endedRun(tracing: Tracing, entry: LogEvent): void {
  const { runId: runID, slot, detail = {} } = entry;
  const from = runID === undefined ? undefined : startedAtOf(runID);
  if (runID === undefined || from === undefined) return;
  const { issue, state, harness, model, outcome, at } = detail;
  const to = isString(at) ? Date.parse(at) : Number.NaN;
  if (!isNumber(to) || !Number.isFinite(to)) return;
  const attributes = { 'run.id': runID, slot, issue, state, harness, model, outcome };
  tracing.runEnded({ runID, from, to, attributes, failed: outcome === 'failed' });
}

export function tracedLog(log: Log, tracing: Tracing | undefined): Log {
  if (tracing === undefined) return log;
  return {
    ...log,
    event: (entry) => {
      log.event(entry);
      if (entry.event === 'run-ended') endedRun(tracing, entry);
    },
  };
}
