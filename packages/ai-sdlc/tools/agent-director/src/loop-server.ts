import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from './errors.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export function refreshServer(context: LoopContext, memory: LoopMemory): Op<void, StateError> {
  return op<{ errors: StateError }>('loop-refresh-server')(async (task) => {
    const read = await task.use(settle(context.herdr.serverID()));
    if (read.kind !== 'ok' || read.value === memory.serverID) return;
    const from = memory.serverID ?? null;
    memory.serverID = read.value;
    await task.use(
      context.cell.update((state) => ({ ...state, herdrServer: memory.serverID ?? null })),
    );
    context.deps.log.event({
      event: 'herdr-server-changed',
      detail: { from, to: read.value ?? null },
    });
  });
}
