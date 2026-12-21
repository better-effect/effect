import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

export const PRESENT_MARK = '{present}';
const MAIN_CLONE_MARK = '{mainClone}';

export interface CleanRoomPlace {
  readonly mainClone: string;
  readonly worktree: string;
  readonly commands: { readonly cleanRoom: readonly string[] };
}

export function cleanRoomCommandOf(
  place: CleanRoomPlace,
  exists: (file: string) => Op<boolean>,
): Op<readonly string[]> {
  return op('gate-clean-room-command')(async (ctx) => {
    const kept: string[] = [];
    for (const word of place.commands.cleanRoom) {
      if (!word.startsWith(PRESENT_MARK)) {
        kept.push(word.replaceAll(MAIN_CLONE_MARK, place.mainClone));
        continue;
      }
      const name = word.slice(PRESENT_MARK.length).replaceAll(MAIN_CLONE_MARK, place.mainClone);
      if (await ctx.use(exists(path.join(place.worktree, name)))) kept.push(name);
    }
    return kept;
  });
}
