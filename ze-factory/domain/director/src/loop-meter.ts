import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES, opMeter, opTimesOf, timedBy } from '@better-effect/zf-model';
import type { OpMeter, RunRecord } from '@better-effect/zf-model';
import { slotOf } from '@better-effect/zf-state';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export const RESULT_WAIT = 'result-wait';
const WATCH = 'watch';

export function startMeter(context: LoopContext, memory: LoopMemory, key: string): OpMeter {
  const meter = opMeter(() => context.deps.clock.now());
  memory.meters.set(key, meter);
  return meter;
}

export function timedStep<A, E>(
  memory: LoopMemory,
  slot: string,
  name: string,
  work: Op<A, E>,
): Op<A, E> {
  return timedBy(memory.meters.get(slot), name, work);
}

export function runIDOf(context: LoopContext, key: string): string | undefined {
  return slotOf(context.cell.get(), key)?.run?.runId;
}

export function endMeter(
  context: LoopContext,
  memory: LoopMemory,
  key: string,
  input: { readonly meter: OpMeter; readonly runID: string | undefined },
): void {
  if (memory.meters.get(key) === input.meter) memory.meters.delete(key);
  const steps = input.meter.steps();
  if (Object.keys(steps).every((name) => name === WATCH)) return;
  const runID = input.runID ?? runIDOf(context, key);
  context.deps.log.event({
    slot: key,
    ...(runID === undefined ? {} : { runId: runID }),
    event: 'op-times',
    detail: { ...opTimesOf(input.meter) },
  });
}

export function noteResultWait(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  run: RunRecord,
): Op<void> {
  return op('loop-result-wait')(async (task) => {
    const meter = memory.meters.get(slot);
    if (meter === undefined) return;
    const { files, clock } = context.deps;
    const read = await task.use(settle(files.runs.modifiedAt(run.runDir, RUN_FILES.result)));
    if (read.kind !== 'ok' || read.value === undefined) return;
    meter.add(RESULT_WAIT, clock.now() - read.value);
  });
}
