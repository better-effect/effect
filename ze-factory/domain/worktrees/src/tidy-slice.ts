import type { WorktreeEntry } from '@better-effect/zf-ports';
import { issueOfName } from './leftover.ts';
import { isRoomPath } from './room-prune.ts';
import { inScratchPlace, issueOfScratch } from './scratch-prune.ts';
import { nameOfPath } from './tidy-note.ts';

export interface TidyShape {
  readonly root: string;
  readonly legacyRoot: string;
}
export interface TidySlice {
  readonly take: readonly string[];
  readonly next: string | undefined;
  readonly wrapped: boolean;
}

export function isTidyCandidate(shape: TidyShape, entry: WorktreeEntry): boolean {
  const name = nameOfPath(entry.path);
  if (issueOfName(name) !== undefined && entry.path === `${shape.root}/${name}`) return true;
  if (isRoomPath(shape.root, entry.path)) return true;
  return (
    entry.branch === undefined &&
    issueOfScratch(name) !== undefined &&
    inScratchPlace(shape, entry.path)
  );
}

export function sliceFrom(
  paths: readonly string[],
  cursor: string | undefined,
  limit: number,
): TidySlice {
  const sorted = paths.toSorted();
  if (sorted.length === 0 || limit < 1) return { take: [], next: cursor, wrapped: false };
  const after = cursor === undefined ? 0 : sorted.findIndex((path) => path > cursor);
  const start = after < 0 ? 0 : after;
  const order = [...sorted.slice(start), ...sorted.slice(0, start)];
  const take = order.slice(0, limit);
  const last = take.at(-1);
  const wrapped = take.includes(sorted.at(-1) ?? '');
  return { take, next: last, wrapped };
}
