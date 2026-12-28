import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { messageOf, RUN_FILES } from '@better-effect/zf-model';
import type { RunRecord, SlotRecord } from '@better-effect/zf-model';
import { RESULT_FILE_MAX } from '@better-effect/zf-work-order';
import { runFilesOf } from '@better-effect/zf-state';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { resultStateOf } from './watch-slot.ts';

export const TURN_POLL_MS = 1000;
export const TURN_POLL_LIMIT_MS = 60_000;
const WHY_LIMIT = 300;

export interface ResultWatch {
  readonly slot: string;
  readonly close: () => void;
}

interface Watched {
  readonly slot: string;
  readonly run: RunRecord;
}

function isComplete(context: LoopContext, run: RunRecord): Op<boolean> {
  return op('loop-result-complete')(async (task) => {
    const file = path.join(run.runDir, RUN_FILES.result);
    const files = runFilesOf(context.deps.files.runs);
    const read = await task.use(settle(files.readSafe(file, RESULT_FILE_MAX)));
    return (
      read.kind === 'ok' &&
      read.value.kind === 'text' &&
      resultStateOf(read.value.text, run.runId) === 'this-run'
    );
  });
}

function isWorking(context: LoopContext, slot: string): Op<boolean> {
  return op('loop-result-working')(async (task) => {
    const seen = await task.use(settle(context.core.agent(slot)));
    return seen.kind === 'ok' && seen.value?.status === 'working';
  });
}

function turnEnded(context: LoopContext, memory: LoopMemory, watched: Watched): Op<boolean> {
  return op('loop-result-turn')(async (task) => {
    const { clock } = context.deps;
    const until = clock.now() + TURN_POLL_LIMIT_MS;
    while (memory.resultWatches.has(watched.run.runId)) {
      if (!(await task.use(isWorking(context, watched.slot)))) return true;
      if (clock.now() >= until) return false;
      await clock.sleep(TURN_POLL_MS, { signal: task.signal });
    }
    return false;
  });
}

function seenOf(
  context: LoopContext,
  memory: LoopMemory,
  watched: Watched,
  onReady: () => void,
): () => void {
  const at = { reading: false, again: false };
  const askedAgain = (): boolean => at.again;
  const look = op('loop-result-seen')(async (task) => {
    do {
      at.again = false;
      const ready =
        (await task.use(isComplete(context, watched.run))) &&
        (await task.use(turnEnded(context, memory, watched)));
      if (ready && memory.resultWatches.has(watched.run.runId)) onReady();
    } while (askedAgain());
    at.reading = false;
  });
  return () => {
    at.again = true;
    if (at.reading) return;
    at.reading = true;
    memory.spawn(look);
  };
}

function watchesResult(record: SlotRecord): boolean {
  return record.role === 'worker' && (record.phase === 'launched' || record.phase === 'running');
}

function open(context: LoopContext, memory: LoopMemory, watched: Watched): void {
  const watch = context.deps.watchFile;
  if (watch === undefined) return;
  const { slot, run } = watched;
  const onChange = seenOf(context, memory, watched, () => {
    memory.onResult(slot);
  });
  const opened = watch({
    dir: run.runDir,
    name: RUN_FILES.result,
    onChange,
  });
  if (opened.kind !== 'ok') {
    context.deps.log.event({
      slot,
      runId: run.runId,
      event: 'result-watch-failed',
      detail: { why: messageOf(opened).slice(0, WHY_LIMIT) },
    });
  }
  const close = opened.kind === 'ok' ? opened.value.close : (): void => undefined;
  memory.resultWatches.set(run.runId, { slot, close });
  onChange();
}

export function syncResultWatches(context: LoopContext, memory: LoopMemory): void {
  if (context.deps.watchFile === undefined) return;
  const wanted = new Map<string, Watched>();
  for (const record of context.cell.get().slots) {
    if (record.run === null || !watchesResult(record)) continue;
    wanted.set(record.run.runId, { slot: record.slot, run: record.run });
  }
  for (const [runID, held] of memory.resultWatches) {
    if (wanted.has(runID)) continue;
    memory.resultWatches.delete(runID);
    held.close();
  }
  for (const [runID, watched] of wanted) {
    if (!memory.resultWatches.has(runID)) open(context, memory, watched);
  }
}

export function closeResultWatches(memory: LoopMemory): void {
  for (const held of memory.resultWatches.values()) held.close();
  memory.resultWatches.clear();
}

export function quietSlots(memory: LoopMemory): void {
  closeResultWatches(memory);
  memory.onResult = () => undefined;
  memory.afterTask = () => undefined;
}
