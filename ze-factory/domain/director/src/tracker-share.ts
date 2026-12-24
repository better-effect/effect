import { DEFAULT_CLOCK, causeOf, op, panic, run } from '@better-effect/kernel';
import type { Op, Result, RunContext } from '@better-effect/kernel';
import type {
  Blocker,
  IssueSnapshot,
  PullSnapshot,
  TrackerComment,
  TrackerError,
} from '@better-effect/zf-model';
import type { PullLabels, TrackerMethods, TrackerPort } from '@better-effect/zf-ports';
import { PACING_KEYS, PASS_KEYS, READ_KEYS, dropOf, shelfOf } from './tracker-shelf.ts';
import type { Clearable, Drop, Entry, Shelf } from './tracker-shelf.ts';

export interface ShareOptions {
  readonly now: () => number;
  readonly shareMs: number;
}

export interface TrackerShare {
  readonly port: TrackerPort;
  readonly newTick: () => void;
  readonly size: () => number;
}

export const COMMENT_IDS_LIMIT = 50_000;

interface Shelves {
  readonly issue: Shelf<IssueSnapshot>;
  readonly comments: Shelf<readonly TrackerComment[]>;
  readonly dependencies: Shelf<readonly Blocker[]>;
  readonly pull: Shelf<PullSnapshot>;
  readonly pullComments: Shelf<readonly TrackerComment[]>;
  readonly pullLabels: Shelf<PullLabels>;
}

interface State {
  readonly shelves: Shelves;
  readonly ids: Map<number, number>;
  readonly now: () => number;
}

interface Read<A> {
  readonly shelf: Shelf<A>;
  readonly key: string;
  readonly item: number;
  readonly made: () => Op<A, TrackerError>;
}

function allShelves(state: State): readonly Clearable[] {
  const { issue, comments, dependencies, pull, pullComments, pullLabels } = state.shelves;
  return [issue, comments, dependencies, pull, pullComments, pullLabels];
}

function dropped(state: State, drop: Drop): void {
  for (const shelf of allShelves(state)) {
    if (drop === 'all') shelf.clear();
    else shelf.dropItem(drop);
  }
}

function learnIDs(state: State, comments: readonly TrackerComment[], item: number): void {
  if (state.ids.size > COMMENT_IDS_LIMIT) state.ids.clear();
  for (const comment of comments) state.ids.set(comment.id, item);
}

function isOp(value: unknown): value is Op<unknown, TrackerError> {
  return typeof value === 'function';
}

function contextOf(ctx: { readonly signal: AbortSignal; readonly now: () => number }): RunContext {
  return {
    signal: ctx.signal,
    clock: { now: () => ctx.now(), sleep: async (ms, options) => DEFAULT_CLOCK.sleep(ms, options) },
  };
}

function answerOf<A>(
  ctx: { readonly fail: (error: TrackerError) => never },
  got: Result<A, TrackerError>,
): A {
  if (got.kind === 'ok') return got.value;
  return got.kind === 'failure' ? ctx.fail(got.error) : panic(causeOf(got));
}

function readThrough<A>(
  state: State,
  read: Read<A>,
  maxAgeMs: number,
  learn?: (value: A) => void,
): Op<A, TrackerError> {
  return op<{ errors: TrackerError }>('tracker-share-read')(async (ctx) => {
    const kept = maxAgeMs > 0 ? read.shelf.fresh(read.key, state.now(), maxAgeMs) : undefined;
    const before = kept === undefined ? undefined : await kept.read;
    if (before?.kind === 'ok') return before.value;
    const pending = run(read.made(), {}, contextOf(ctx));
    const entry: Entry<A> = { item: read.item, at: state.now(), read: pending };
    read.shelf.keep(read.key, entry);
    const got = await pending;
    if (got.kind !== 'ok') read.shelf.forget(read.key, entry);
    else learn?.(got.value);
    return answerOf(ctx, got);
  });
}

function sinceFilter(
  comments: readonly TrackerComment[],
  since: string,
): readonly TrackerComment[] {
  const at = Date.parse(since);
  return comments.filter((comment) => Date.parse(comment.updatedAt) >= at);
}

function commentsRead(
  state: State,
  methods: TrackerMethods,
  maxAgeMs: number,
): TrackerMethods['comments'] {
  const shelf = state.shelves.comments;
  return (n, since) =>
    op<{ errors: TrackerError }>('tracker-share-comments')(async (ctx) => {
      const kept =
        since === undefined || maxAgeMs <= 0 || !Number.isFinite(Date.parse(since))
          ? undefined
          : shelf.fresh(`${String(n)}|`, state.now(), maxAgeMs);
      const whole = kept === undefined ? undefined : await kept.read;
      if (since !== undefined && whole?.kind === 'ok') return sinceFilter(whole.value, since);
      const read = {
        shelf,
        key: `${String(n)}|${since ?? ''}`,
        item: n,
        made: () => methods.comments(n, since),
      };
      return ctx.use(
        readThrough(state, read, maxAgeMs, (value) => {
          learnIDs(state, value, n);
        }),
      );
    });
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

function readsOf(state: State, methods: TrackerMethods, maxAgeMs: number): Partial<TrackerMethods> {
  const { shelves } = state;
  const one = <A>(
    shelf: Shelf<A>,
    n: number,
    made: () => Op<A, TrackerError>,
  ): Op<A, TrackerError> => readThrough(state, { shelf, key: String(n), item: n, made }, maxAgeMs);
  return {
    issue: (n) => one(shelves.issue, n, () => methods.issue(n)),
    comments: commentsRead(state, methods, maxAgeMs),
    dependencies: (n) => one(shelves.dependencies, n, () => methods.dependencies(n)),
    pull: (n) => one(shelves.pull, n, () => methods.pull(n)),
    pullComments: (n) =>
      readThrough(
        state,
        {
          shelf: shelves.pullComments,
          key: String(n),
          item: n,
          made: () => methods.pullComments(n),
        },
        maxAgeMs,
        (value) => {
          learnIDs(state, value, n);
        },
      ),
    pullLabels: (n) => one(shelves.pullLabels, n, () => methods.pullLabels(n)),
  };
}

function viewOver(state: State, methods: TrackerMethods, maxAgeMs: number): TrackerMethods {
  const view: TrackerMethods = { ...methods };
  for (const key of Object.keys(methods)) {
    if (PACING_KEYS.includes(key)) Reflect.deleteProperty(view, key);
    else if (!READ_KEYS.includes(key) && !PASS_KEYS.includes(key)) {
      Reflect.set(view, key, writing(state, methods, key));
    }
  }
  return Object.assign(view, readsOf(state, methods, maxAgeMs));
}

export function shareTracker(port: TrackerPort, options: ShareOptions): TrackerShare {
  const state: State = {
    shelves: {
      issue: shelfOf(),
      comments: shelfOf(),
      dependencies: shelfOf(),
      pull: shelfOf(),
      pullComments: shelfOf(),
      pullLabels: shelfOf(),
    },
    ids: new Map(),
    now: options.now,
  };
  const { may, budget } = port;
  const shared = viewOver(state, port, options.shareMs);
  const wrapped: TrackerPort = {
    ...viewOver(state, port, 0),
    shared,
    ...(may === undefined ? {} : { may: viewOver(state, may, 0) }),
    ...(budget === undefined ? {} : { budget }),
  };
  return {
    port: wrapped,
    newTick: () => {
      for (const shelf of allShelves(state)) shelf.clear();
    },
    size: () => allShelves(state).reduce((sum, shelf) => sum + shelf.size(), 0),
  };
}
