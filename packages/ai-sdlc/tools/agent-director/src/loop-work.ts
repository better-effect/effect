import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from './errors.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { claimedFlow, slotTask, startBeatFor } from './loop-slot.ts';
import { MAX_WORKERS, RETRY_START_EVERY_MS } from './model.ts';
import type { SlotRecord } from './model.ts';

export const SUMMARY_TOKEN = 'summary';

function needsTask(record: SlotRecord, memory: LoopMemory, now: number): boolean {
  if (memory.tasks.has(record.slot) || record.role !== 'worker') return false;
  if (record.phase !== 'free') return true;
  if (record.session.state !== 'not-started') return false;
  const last = memory.lastTry.get(record.slot);
  return last === undefined || now - last >= RETRY_START_EVERY_MS;
}

export function launchWork(context: LoopContext, memory: LoopMemory): void {
  const now = context.deps.clock.now();
  for (const record of context.cell.get().slots) {
    if (memory.tasks.size >= MAX_WORKERS) return;
    if (!needsTask(record, memory, now)) continue;
    if (record.phase === 'free') memory.lastTry.set(record.slot, now);
    memory.start(record.slot, slotTask(record, memory, context));
  }
}

export function claimStep(context: LoopContext, memory: LoopMemory): Op<void, StateError> {
  return op<{ errors: StateError }>('loop-claim')(async (task) => {
    if (memory.signal.kind !== 'none' || context.cell.get().hold !== null) return;
    const picked = await task.use(
      context.steps.claimForFreeSlots({
        now: context.deps.clock.now(),
        exclude: [...memory.retiring, ...memory.tasks.keys()],
      }),
    );
    memory.fatal = picked.fatal;
    if (picked.boardFailure !== undefined) {
      context.deps.log.warn(`contribute: the board could not be read (${picked.boardFailure})`);
    }
    for (const claimed of picked.claimed) {
      if (memory.tasks.has(claimed.slot)) continue;
      startBeatFor(context, memory, claimed);
      memory.start(claimed.slot, claimedFlow(context, memory, claimed));
    }
  });
}

export function launchJobs(context: LoopContext, memory: LoopMemory): void {
  if (memory.signal.kind !== 'none') return;
  const due = context.steps.dueJobs({
    state: context.cell.get(),
    now: context.deps.clock.now(),
  });
  for (const name of due) {
    if (!memory.tasks.has(name)) memory.start(name, context.steps.runJob({ slot: name }));
  }
}

function summaryOf(record: SlotRecord): string {
  return record.run === null
    ? record.phase
    : `#${String(record.run.issue)} ${record.run.state} ${record.phase}`;
}

export function refreshTokens(context: LoopContext, memory: LoopMemory): Op<void> {
  return op('loop-tokens')(async (task) => {
    for (const record of context.cell.get().slots) {
      const place = record.herdr;
      const summary = summaryOf(record);
      if (place === null || memory.shown.get(record.slot) === summary) continue;
      memory.shown.set(record.slot, summary);
      await task.use(settle(context.herdr.setToken(place.paneId, SUMMARY_TOKEN, summary)));
    }
  });
}
