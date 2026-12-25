import { runFolderOf } from '@better-effect/zf-model';
import { worktreesRootOf } from '@better-effect/zf-worktrees';
import type { BackgroundPlace } from './background-place.ts';
import type { WiringContext } from './loop-context.ts';
import { tuningOf } from './wiring-tuning.ts';

export function backgroundPlaceOf(c: WiringContext): BackgroundPlace {
  const { mainClone, config } = c.plan;
  return {
    login: () => c.cell.get().login,
    machine: () => c.cell.get().machine,
    root: worktreesRootOf(mainClone, config.worktreesFolder),
    mainClone,
    nxCacheFolder: config.nxCacheFolder,
    times: tuningOf(c).prepare,
    freeBytes: () => c.deps.files.freeBytes(mainClone),
    runDirOf: (mark) => runFolderOf(c.commonDir, config.scratchFolder, mark),
  };
}
