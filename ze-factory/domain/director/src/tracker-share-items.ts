import { ok, op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { HeldItem, HeldItems, ItemsOptions, TrackerPacing } from '@better-effect/zf-ports';
import { learnIDs, unchangedOf } from './tracker-share-read.ts';
import type { State } from './tracker-share-read.ts';

type ItemsRead = NonNullable<TrackerPacing['heldItems']>;

export function writtenSince(state: State, item: number, at: number): boolean {
  return state.wroteAll >= at || (state.wrote.get(item) ?? -Infinity) >= at;
}

function keepOne(state: State, n: number, item: HeldItem, at: number): void {
  const { issue, comments, dependencies } = state.shelves;
  issue.keep(String(n), { item: n, at, read: Promise.resolve(ok(item.issue)) });
  if (item.comments !== undefined) {
    learnIDs(state, item.comments, n);
    comments.keep(`${String(n)}|`, { item: n, at, read: Promise.resolve(ok(item.comments)) });
  }
  if (item.blockers !== undefined) {
    const on = item.blockers.map((blocker) => blocker.number);
    dependencies.keep(String(n), { item: n, at, on, read: Promise.resolve(ok(item.blockers)) });
  }
}

export function keepShared(state: State, items: HeldItems, at: number): void {
  for (const [n, item] of items) {
    if (!writtenSince(state, n, at)) keepOne(state, n, item, at);
  }
}

function freshIn(state: State, n: number, withBlockers: boolean, shareMs: number): boolean {
  const now = state.now();
  const { issue, comments, dependencies } = state.shelves;
  const key = String(n);
  return (
    issue.fresh(key, now, shareMs) !== undefined &&
    comments.fresh(`${key}|`, now, shareMs) !== undefined &&
    (!withBlockers || dependencies.fresh(key, now, shareMs) !== undefined)
  );
}

export function unchangedItem(state: State, n: number, withBlockers: boolean): boolean {
  const { issue, comments, dependencies, heldIssue, heldComments } = state.shelves;
  const key = String(n);
  const cover = 'item';
  return (
    unchangedOf(state, { shelf: issue, held: heldIssue, key, cover }) !== undefined &&
    unchangedOf(state, { shelf: comments, held: heldComments, key: `${key}|`, cover }) !==
      undefined &&
    (!withBlockers ||
      unchangedOf(state, { shelf: dependencies, key, cover: 'edges' }) !== undefined)
  );
}

export interface SharedItems {
  readonly heldItems: ItemsRead;
  readonly prefetch: (numbers: readonly number[], options?: ItemsOptions) => Op<void>;
}

export function sharedItemsOf(state: State, read: ItemsRead, shareMs: number): SharedItems {
  const heldItems: ItemsRead = (numbers, options) =>
    op<{ errors: TrackerError }>('tracker-share-items')(async (ctx) => {
      const at = state.now();
      const items = await ctx.use(read(numbers, options));
      keepShared(state, items, at);
      return items;
    });
  return {
    heldItems,
    prefetch: (numbers, options) =>
      op('tracker-share-prefetch')(async (ctx) => {
        if (shareMs <= 0) return;
        const blockers = options?.blockers ?? [];
        const known = (n: number): boolean =>
          freshIn(state, n, blockers.includes(n), shareMs) ||
          (options?.watched === true && unchangedItem(state, n, blockers.includes(n)));
        const wanted = [...new Set(numbers)].filter((n) => !known(n));
        if (wanted.length === 0) return;
        const asked = blockers.filter((n) => wanted.includes(n));
        await ctx.use(settle(heldItems(wanted, { blockers: asked })));
      }),
  };
}
