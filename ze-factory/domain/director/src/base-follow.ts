import { pageReadersOf, readersOf } from './base-readers.ts';
import type { WiringContext } from './loop-context.ts';
import { followsBase } from './self-update.ts';

export { pageReadersOf, readersOf } from './base-readers.ts';

export interface FollowInput {
  readonly follow: boolean;
  readonly mayMove: boolean;
  readonly pages: readonly string[];
  readonly isPage?: (path: string) => boolean;
  readonly watched: readonly string[];
  readonly ignored: (path: string) => boolean;
}

export function followOf(
  c: WiringContext,
  watched: readonly string[],
  ignored: (path: string) => boolean,
): FollowInput {
  const follow = followsBase(c.plan);
  const state = c.cell.get();
  const { processEntry, processFolder } = c.plan.config;
  const pages = pageReadersOf(state) === 0 ? [] : [processEntry, processFolder];
  return { follow, mayMove: readersOf(state) === 0, pages, watched, ignored };
}
