import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { claimFirstMay } from './claim-first.ts';
import { restoreFollows } from './follow-pending.ts';
import { HOUSEKEEPING_EVERY_MS } from './housekeeping.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { mayHold } from './recovered-file.ts';
import { readResume } from './resume-file.ts';
import { requeueKilled } from './resume-requeue.ts';

export const RESUME_HOUSEKEEPING_MS = 300_000;

function drainTaken(context: LoopContext): Op<void> {
  return op('loop-take-drain')(async (task) => {
    const { log, files } = context.deps;
    const read = await task.use(settle(files.stop.read()));
    if (read.kind === 'ok' && read.value !== undefined) return;
    const saved = await task.use(settle(files.stop.write('drain flag\n')));
    log.event({ event: 'drain-carried', detail: { saved: saved.kind === 'ok' } });
  });
}

function takeResume(context: LoopContext, memory: LoopMemory): Op<void> {
  return op('loop-take-resume')(async (task) => {
    const { deps, tracker } = context;
    const read = await task.use(settle(readResume(deps, memory.previousStart?.startId)));
    const data = read.kind === 'ok' ? read.value : undefined;
    if (data === undefined) return;
    const now = deps.clock.now();
    const pausedMs = Math.max(0, ...Object.values(data.pausedUntil).map((until) => until - now));
    if (pausedMs > 0) tracker.pauseUntil?.(data.pausedUntil);
    const kept = context.heavy?.restore?.(data.queue) ?? 0;
    memory.housekeepingAt = now - HOUSEKEEPING_EVERY_MS + RESUME_HOUSEKEEPING_MS;
    await task.use(requeueKilled(context, data.at));
    if (data.stop === 'drain') await task.use(drainTaken(context));
    memory.claimFirst.on = await task.use(claimFirstMay(context, now - data.at));
    deps.log.event({
      event: 'resume-started',
      detail: {
        downMs: now - data.at,
        pausedMs,
        queued: data.queue.length,
        kept,
        claimFirst: memory.claimFirst.on,
      },
    });
  });
}

export function holdFirst(context: LoopContext, memory: LoopMemory): Op<ReadonlySet<string>> {
  return op('loop-hold-first')(async (task) => {
    await task.use(takeResume(context, memory));
    await task.use(restoreFollows(context, memory));
    if (!(await task.use(mayHold(context, memory)))) {
      memory.claimFirst.on = false;
      return new Set<string>();
    }
    if (memory.claimFirst.on) return new Set<string>();
    return task.use(context.steps.holdAll());
  });
}
