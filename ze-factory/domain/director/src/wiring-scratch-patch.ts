import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';
import type { ScratchPatch } from '@better-effect/zf-worktrees';

export interface PatchFolders {
  readonly runFolder: (runID: string) => string;
  readonly scratchRoot: (runID: string) => string;
}

export function patchSaverOf(
  files: RunFiles,
  folders: PatchFolders,
): (input: ScratchPatch) => Op<string | undefined> {
  return ({ runID, name, patch }) =>
    op('scratch-patch-save')(async (ctx) => {
      const old = folders.runFolder(runID);
      const there = await ctx.use(attempt(files.exists(old)));
      const folder = there.kind === 'ok' && there.value ? old : folders.scratchRoot(runID);
      const file = `${folder}/scratch-${name}.patch`;
      const written = await ctx.use(attempt(files.writeText(file, patch)));
      if (written.kind !== 'ok') return undefined;
      const back = await ctx.use(attempt(files.readText(file)));
      return back.kind === 'ok' && back.value !== undefined && back.value.trim() !== ''
        ? file
        : undefined;
    });
}
