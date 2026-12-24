import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';
import type { PatchSink } from '@better-effect/zf-worktrees';

export const BASE_SUFFIX = '.base';

export function patchSinkOf(files: RunFiles, folder: Op<string>): PatchSink {
  return {
    fileOf: (name) =>
      op('scratch-patch-file')(async (ctx) => `${await ctx.use(folder)}/scratch-${name}.patch`),
    seal: ({ file, base }) =>
      op('scratch-patch-seal')(async (ctx) => {
        const side = await ctx.use(attempt(files.writeText(`${file}${BASE_SUFFIX}`, `${base}\n`)));
        if (side.kind !== 'ok') return false;
        const back = await ctx.use(attempt(files.readText(file)));
        return back.kind === 'ok' && back.value !== undefined && back.value.trim() !== '';
      }),
    discard: (file) =>
      op('scratch-patch-discard')(async (ctx) => {
        await ctx.use(attempt(files.remove(`${file}${BASE_SUFFIX}`)));
      }),
  };
}
