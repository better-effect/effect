import type { DirectorEnd, LoopContext, LoopMemory } from './loop-context.ts';

export function noteStopEnded(context: LoopContext, memory: LoopMemory, end: DirectorEnd): void {
  const { cell, deps } = context;
  const live = cell
    .get()
    .slots.filter(
      ({ role, run }) =>
        role === 'worker' && run !== null && run.claimCommentId !== null && !run.finish.released,
    );
  deps.log.event({
    event: 'stop-ended',
    detail: {
      kind: memory.signal.kind,
      reason: end.reason,
      exit: end.exit,
      ms: memory.stopAskedAt === undefined ? null : deps.clock.now() - memory.stopAskedAt,
      live: live.length,
    },
  });
}
