import { ok, op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { HeldItems, TrackerMethods, TrackerPort } from '@better-effect/zf-ports';
import { allShelves, callShelves, keptOf, learnIDs, readsOf } from './tracker-share-read.ts';
import type { Ages, State } from './tracker-share-read.ts';
import { PACING_KEYS, PASS_KEYS, READ_KEYS, dropOf, shelfOf } from './tracker-shelf.ts';
import type { Drop } from './tracker-shelf.ts';
import { sharedItemsOf, writtenSince } from './tracker-share-items.ts';

export { COMMENT_IDS_LIMIT } from './tracker-share-read.ts';

export interface ShareOptions {
  readonly now: () => number;
  readonly shareMs: number;
  readonly heldEveryMs?: number;
}

export interface TrackerShare {
  readonly port: TrackerPort;
  readonly urgent: TrackerPort;
  readonly newTick: () => void;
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

function writing(state: State, methods: TrackerMethods, key: string): unknown {
  const fn: unknown = Reflect.get(methods, key);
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
  for (const key of Object.keys(methods)) {
    if (PACING_KEYS.includes(key)) Reflect.deleteProperty(view, key);
    else if (!READ_KEYS.includes(key) && !PASS_KEYS.includes(key)) {
      Reflect.set(view, key, writing(state, methods, key));
    }
  }
  return Object.assign(view, readsOf(state, methods, ages));
}

function keepHeld(state: State, items: HeldItems, at: number): void {
  const { heldIssue, heldComments } = state.shelves;
  heldIssue.clear();
  heldComments.clear();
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
      const read = port.heldItems;
      const at = state.now();
      if (read === undefined || everyMs <= 0 || numbers.length === 0 || at < nextAt) return;
      nextAt = at + everyMs;
      const got = await ctx.use(settle(read(numbers)));
      if (got.kind !== 'ok') return;
      nextAt = at + gap;
      keepHeld(state, got.value, at);
    });
}

function stateOf(options: ShareOptions): State {
  return {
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
): Pick<TrackerPort, 'pausedUntil' | 'pauseUntil' | 'ciRuns' | 'ghRead'> {
  const { pausedUntil, pauseUntil, ciRuns, ghRead } = port;
  return {
    ...(ghRead === undefined ? {} : { ghRead }),
    ...(pausedUntil === undefined ? {} : { pausedUntil }),
    ...(pauseUntil === undefined ? {} : { pauseUntil }),
    ...(ciRuns === undefined ? {} : { ciRuns }),
  };
}

export function shareTracker(port: TrackerPort, options: ShareOptions): TrackerShare {
  const state = stateOf(options);
  const { may, first = port, budget, laneReport, heldItems, flush } = port;
  const shareMs = options.shareMs;
  const heldMs = options.heldEveryMs ?? 0;
  const heldAges: Ages = { call: shareMs, held: heldMs };
  const heldAt = (n: number): number | undefined => {
    const { comments: shelf, heldComments: held } = state.shelves;
    return keptOf(state, { shelf, held, key: `${String(n)}|` }, heldAges)?.at;
  };
  const wrappedOver = (base: TrackerMethods): TrackerPort => ({
    ...viewOver(state, base, NO_AGES),
    shared: viewOver(state, base, { call: shareMs, held: Math.min(shareMs, heldMs) }),
    held: viewOver(state, first, heldAges),
    heldAt,
    ...(may === undefined ? {} : { may: viewOver(state, may, NO_AGES) }),
    ...(budget === undefined ? {} : { budget }),
    ...(laneReport === undefined ? {} : { laneReport }),
    ...(heldItems === undefined ? {} : sharedItemsOf(state, heldItems, shareMs)),
    ...(flush === undefined ? {} : { flush }),
    ...unsharedOf(port),
  });
  return {
    port: wrappedOver(port),
    urgent: wrappedOver(first),
    newTick: () => {
      for (const shelf of callShelves(state)) shelf.clear();
    },
    refreshHeld: refreshOf(state, port, options),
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
