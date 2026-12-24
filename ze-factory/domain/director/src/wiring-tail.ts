import path from 'node:path';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import type { FinishDeps } from './finish-types.ts';
import { liveRunDirs } from './housekeeping-runs.ts';
import type { WiringContext } from './loop-context.ts';
import { recoverTails } from './tail-recover.ts';

export function recoverTailsOf(c: WiringContext, d: FinishDeps): () => Op<number, StateError> {
  const { config } = c.plan;
  const roots = [config.scratchFolder, ...config.earlierScratchFolders].map((folder) =>
    path.join(c.commonDir, folder),
  );
  return () =>
    recoverTails(d, {
      roots,
      live: () => liveRunDirs(c.cell.get()),
      has: (key) => c.memory.tasks.has(key),
      start: (key, work) => {
        c.memory.start(key, work);
      },
    });
}
