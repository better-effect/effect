import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';
import type { PatchSink } from '@better-effect/zf-worktrees';
import { patchSinkOf } from './scratch-patch-sink.ts';

export interface PatchFolders {
  readonly runFolder: (runID: string) => string;
  readonly scratchRoot: (runID: string) => string;
}

function folderOf(files: RunFiles, folders: PatchFolders, runID: string): Op<string> {
  return op('scratch-patch-folder')(async (ctx) => {
    const old = folders.runFolder(runID);
    const there = await ctx.use(attempt(files.exists(old)));
    return there.kind === 'ok' && there.value ? old : folders.scratchRoot(runID);
  });
}

export function sinkFactoryOf(
  files: RunFiles,
  folders: PatchFolders,
): (runID: string) => PatchSink {
  return (runID) => patchSinkOf(files, folderOf(files, folders, runID));
}
