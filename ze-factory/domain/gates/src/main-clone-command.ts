import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Command } from '@better-effect/zf-model';

export const PRESENT_MARK = '{present}';
const MAIN_CLONE_MARK = '{mainClone}';

export interface MainClonePlace {
  readonly mainClone: string;
  readonly worktree: string;
}
export type MainCloneCommand =
  | { readonly kind: 'command'; readonly command: Command }
  | { readonly kind: 'missing'; readonly path: string };

export function mainCloneCommandOf(
  words: readonly string[],
  place: MainClonePlace,
  exists: (file: string) => Op<boolean>,
): Op<MainCloneCommand> {
  return op('gate-main-clone-command')(async (ctx) => {
    const kept: string[] = [];
    const inMainClone = `${place.mainClone}${path.sep}`;
    for (const word of words) {
      const marked = word.startsWith(PRESENT_MARK);
      const name = (marked ? word.slice(PRESENT_MARK.length) : word).replaceAll(
        MAIN_CLONE_MARK,
        place.mainClone,
      );
      if (marked && !(await ctx.use(exists(path.join(place.worktree, name))))) continue;
      if (!marked && name.startsWith(inMainClone) && !(await ctx.use(exists(name)))) {
        return { kind: 'missing', path: name };
      }
      kept.push(name);
    }
    return { kind: 'command', command: kept };
  });
}
