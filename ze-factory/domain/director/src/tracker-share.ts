import { ok, op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ChangeFeedConfig, ItemReads, TrackerError } from '@better-effect/zf-model';
import { isPacingMember } from '@better-effect/zf-ports';
import type { HeldItems, TrackerMethods, TrackerPort } from '@better-effect/zf-ports';
import { changeFeed } from './change-feed.ts';
import type { FeedReport } from './change-feed.ts';
import {
  allShelves,
  callShelves,
  keptOf,
  learnIDs,
  readsOf,
  unchangedOf,
} from './tracker-share-read.ts';
import type { Ages, State } from './tracker-share-read.ts';
import { PASS_KEYS, READ_KEYS, dropOf, shelfOf } from './tracker-shelf.ts';
import type { Drop } from './tracker-shelf.ts';
import { sharedItemsOf, unchangedItem, writtenSince } from './tracker-share-items.ts';

export interface ShareOptions {
  readonly now: () => number;
  readonly shareMs: number;
  readonly heldEveryMs?: number;
  readonly feed?: ChangeFeedConfig;
  readonly itemReads?: ItemReads;
}

export interface TrackerShare {
  readonly port: TrackerPort;
  readonly urgent: TrackerPort;
  readonly newTick: () => void;
  readonly feedReport: () => FeedReport | undefined;
  readonly refreshHeld: (numbers: readonly number[]) => Op<void>;
  readonly size: () => number;
}

const NO_AGES: Ages = Object.freeze({ call: 0, held: 0 });
export const WROTE_LIMIT = 50_000;

function dropped(state: State, drop: Drop): void {
  const now = state.now();
  if (state.wrote.size > WROTE_LIMIT) {
    state.wrote.clear();
    state.wroteAll = now;
  }
  if (drop === 'all') state.wroteAll = now;
  else state.wrote.set(drop, now);
  for (const shelf of allShelves(state)) {
    if (drop === 'all') shelf.clear();
    else shelf.dropItem(drop);
  }
}

function isOp(value: unknown): value is Op<unknown, TrackerError> {
  return typeof value === 'function';
}

function writing(state: State, methods: TrackerMethods, key: string, fn: unknown): unknown {
  if (typeof fn !== 'function') return fn;
  return (...args: unknown[]): unknown => {
    const drop = dropOf(key, args, (id) => state.ids.get(id));
    const made: unknown = Reflect.apply(fn, methods, args);
    if (!isOp(made)) {
      dropped(state, drop);
      return made;
    }
    return op<{ errors: TrackerError }>('tracker-share-write')(async (ctx) => {
      try {
        return await ctx.use(made);
      } finally {
        dropped(state, drop);
      }
    });
  };
}

function viewOver(state: State, methods: TrackerMethods, ages: Ages): TrackerMethods {
  const view: TrackerMethods = { ...methods };
  for (const [key, member] of Object.entries(methods)) {
    if (isPacingMember(key)) Reflect.deleteProperty(view, key);
    else if (!READ_KEYS.includes(key) && !PASS_KEYS.includes(key)) {
      Reflect.set(view, key, writing(state, methods, key, member));
    }
  }
  return Object.assign(view, readsOf(state, methods, ages));
}

function keepHeld(state: State, items: HeldItems, at: number): void {
  const { heldIssue, heldComments } = state.shelves;
  if (state.feed === undefined) {
    heldIssue.clear();
    heldComments.clear();
  }
  for (const [n, item] of items) {
    if (writtenSince(state, n, at)) continue;
    heldIssue.keep(String(n), { item: n, at, read: Promise.resolve(ok(item.issue)) });
    if (item.comments === undefined) continue;
    learnIDs(state, item.comments, n);
    heldComments.keep(`${String(n)}|`, { item: n, at, read: Promise.resolve(ok(item.comments)) });
  }
}

function refreshOf(
  state: State,
  port: TrackerPort,
  options: ShareOptions,
): TrackerShare['refreshHeld'] {
  const everyMs = options.heldEveryMs ?? 0;
  const gap = Math.max(everyMs - options.shareMs, 0);
  let nextAt = -Infinity;
  return (numbers) =>
    op('tracker-held-refresh')(async (ctx) => {
      if (state.feed !== undefined) await ctx.use(state.feed.poll());
      const read = port.heldItems;
      const at = state.now();
      if (read === undefined || everyMs <= 0 || numbers.length === 0 || at < nextAt) return;
      const wanted = numbers.filter((n) => !unchangedItem(state, n, false));
      if (wanted.length === 0) return;
      nextAt = at + everyMs;
      const got = await ctx.use(settle(read(wanted)));
      if (got.kind !== 'ok') return;
      nextAt = at + gap;
      keepHeld(state, got.value, at);
    });
}

function stateOf(port: TrackerPort, options: ShareOptions): State {
  const { feed: config, now } = options;
  const { changes, heldItems } = port;
  return {
    ...(options.itemReads === 'graphql' && heldItems !== undefined ? { items: heldItems } : {}),
    ...(config?.enabled === true && changes !== undefined
      ? { feed: changeFeed({ port: changes, config, now }) }
      : {}),
    shelves: {
      issue: shelfOf(),
      comments: shelfOf(),
      dependencies: shelfOf(),
      pull: shelfOf(),
      pullComments: shelfOf(),
      pullLabels: shelfOf(),
      heldIssue: shelfOf(),
      heldComments: shelfOf(),
    },
    ids: new Map(),
    wrote: new Map(),
    now: options.now,
    wroteAll: -Infinity,
  };
}

function unsharedOf(
  port: TrackerPort,
): Pick<
  TrackerPort,
  'pausedUntil' | 'pauseUntil' | 'ciRuns' | 'ciTexts' | 'ghRead' | 'prefetch' | 'changes'
> {
  const { pausedUntil, pauseUntil, ciRuns, ciTexts, ghRead, prefetch, changes } = port;
  return {
    ...(changes === undefined ? {} : { changes }),
    ...(prefetch === undefined ? {} : { prefetch }),
    ...(ghRead === undefined ? {} : { ghRead }),
    ...(pausedUntil === undefined ? {} : { pausedUntil }),
    ...(pauseUntil === undefined ? {} : { pauseUntil }),
    ...(ciRuns === undefined ? {} : { ciRuns }),
    ...(ciTexts === undefined ? {} : { ciTexts }),
  };
}

export function shareTracker(port: TrackerPort, options: ShareOptions): TrackerShare {
  const state = stateOf(port, options);
  const { may, first = port, budget, laneReport, heldItems, flush } = port;
  const shareMs = options.shareMs;
  const heldMs = options.heldEveryMs ?? 0;
  const { feed } = state;
  const watched = feed !== undefined;
  const heldAges: Ages = { call: shareMs, held: heldMs, watched };
  const sharedAges: Ages = { call: shareMs, held: Math.min(shareMs, heldMs) };
  const heldAt = (n: number): number | undefined => {
    const { comments: shelf, heldComments: held } = state.shelves;
    const where = { shelf, held, key: `${String(n)}|`, cover: 'item' } as const;
    const kept = keptOf(state, where, { ...heldAges, watched: false });
    if (kept !== undefined) return kept.at;
    const unchanged = unchangedOf(state, where);
    return unchanged && Math.max(unchanged.at, feed?.provenAt() ?? unchanged.at);
  };
  const wrappedOver = (base: TrackerMethods): TrackerPort => ({
    ...viewOver(state, base, NO_AGES),
    shared: viewOver(state, base, sharedAges),
    ...(watched ? { watched: viewOver(state, base, { ...sharedAges, watched }) } : {}),
    held: viewOver(state, first, heldAges),
    heldAt,
    ...(may === undefined ? {} : { may: viewOver(state, may, NO_AGES) }),
    ...(budget === undefined ? {} : { budget }),
    ...(laneReport === undefined ? {} : { laneReport }),
    ...unsharedOf(port),
    ...(heldItems === undefined ? {} : sharedItemsOf(state, heldItems, shareMs)),
    ...(flush === undefined ? {} : { flush }),
  });
  return {
    port: wrappedOver(port),
    urgent: wrappedOver(first),
    newTick: () => {
      for (const shelf of callShelves(state)) {
        if (feed === undefined) shelf.clear();
        else shelf.turn(feed.young);
      }
      if (feed === undefined) return;
      state.shelves.heldIssue.retain(feed.young);
      state.shelves.heldComments.retain(feed.young);
    },
    refreshHeld: refreshOf(state, port, options),
    feedReport: () => feed?.report(),
    size: () => allShelves(state).reduce((sum, shelf) => sum + shelf.size(), 0),
  };
}

export function heldNumbersOf(
  slots: readonly { readonly run: { readonly issue: number } | null }[],
): readonly number[] {
  return [...new Set(slots.flatMap((slot) => (slot.run === null ? [] : [slot.run.issue])))];
}

export function refreshHeld(context: {
  readonly share?: TrackerShare;
  readonly cell: {
    readonly get: () => {
      readonly slots: readonly { readonly run: { readonly issue: number } | null }[];
    };
  };
}): Op<void> {
  return op('loop-held-refresh')(async (task) => {
    const { share } = context;
    if (share === undefined) return;
    await task.use(share.refreshHeld(heldNumbersOf(context.cell.get().slots)));
  });
}
