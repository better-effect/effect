import { causeOf, op, panic, run } from '@better-effect/kernel';
import type { Op, Result, RunContext, SleepOptions } from '@better-effect/kernel';
import type {
  Blocker,
  IssueSnapshot,
  PullSnapshot,
  TrackerComment,
  TrackerError,
} from '@better-effect/zf-model';
import type { PullLabels, TrackerMethods } from '@better-effect/zf-ports';
import type { Clearable, Entry, Shelf } from './tracker-shelf.ts';

export const COMMENT_IDS_LIMIT = 50_000;

export interface Shelves {
  readonly issue: Shelf<IssueSnapshot>;
  readonly comments: Shelf<readonly TrackerComment[]>;
  readonly dependencies: Shelf<readonly Blocker[]>;
  readonly pull: Shelf<PullSnapshot>;
  readonly pullComments: Shelf<readonly TrackerComment[]>;
  readonly pullLabels: Shelf<PullLabels>;
  readonly heldIssue: Shelf<IssueSnapshot>;
  readonly heldComments: Shelf<readonly TrackerComment[]>;
}

export interface State {
  readonly shelves: Shelves;
  readonly ids: Map<number, number>;
  readonly wrote: Map<number, number>;
  readonly now: () => number;
  wroteAll: number;
}

export interface Ages {
  readonly call: number;
  readonly held: number;
}

interface Read<A> {
  readonly shelf: Shelf<A>;
  readonly held?: Shelf<A>;
  readonly key: string;
  readonly item: number;
  readonly made: () => Op<A, TrackerError>;
}

export function callShelves(state: State): readonly Clearable[] {
  const { issue, comments, dependencies, pull, pullComments, pullLabels } = state.shelves;
  return [issue, comments, dependencies, pull, pullComments, pullLabels];
}

export function allShelves(state: State): readonly Clearable[] {
  const { heldIssue, heldComments } = state.shelves;
  return [...callShelves(state), heldIssue, heldComments];
}

export function learnIDs(state: State, comments: readonly TrackerComment[], item: number): void {
  if (state.ids.size > COMMENT_IDS_LIMIT) state.ids.clear();
  for (const comment of comments) state.ids.set(comment.id, item);
}

function contextOf(ctx: {
  readonly signal: AbortSignal;
  readonly now: () => number;
  readonly sleep: (ms: number, options?: SleepOptions) => Promise<void>;
}): RunContext {
  return {
    signal: ctx.signal,
    clock: { now: () => ctx.now(), sleep: async (ms, options) => ctx.sleep(ms, options) },
  };
}

function answerOf<A>(
  ctx: { readonly fail: (error: TrackerError) => never },
  got: Result<A, TrackerError>,
): A {
  if (got.kind === 'ok') return got.value;
  return got.kind === 'failure' ? ctx.fail(got.error) : panic(causeOf(got));
}

function newest<A>(
  first: Entry<A> | undefined,
  second: Entry<A> | undefined,
): Entry<A> | undefined {
  if (first === undefined) return second;
  return second === undefined || first.at >= second.at ? first : second;
}

export function keptOf<A>(
  state: State,
  where: { readonly shelf: Shelf<A>; readonly held?: Shelf<A>; readonly key: string },
  ages: Ages,
): Entry<A> | undefined {
  const now = state.now();
  const called = ages.call > 0 ? where.shelf.fresh(where.key, now, ages.call) : undefined;
  const held = ages.held > 0 ? where.held?.fresh(where.key, now, ages.held) : undefined;
  return newest(called, held);
}

export function readThrough<A>(
  state: State,
  read: Read<A>,
  ages: Ages,
  learn?: (value: A) => void,
): Op<A, TrackerError> {
  return op<{ errors: TrackerError }>('tracker-share-read')(async (ctx) => {
    const kept = keptOf(state, read, ages);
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

export function commentsRead(
  state: State,
  methods: TrackerMethods,
  ages: Ages,
): TrackerMethods['comments'] {
  const shelf = state.shelves.comments;
  const held = state.shelves.heldComments;
  const learn = (n: number) => (value: readonly TrackerComment[]) => {
    learnIDs(state, value, n);
  };
  return (n, since) =>
    op<{ errors: TrackerError }>('tracker-share-comments')(async (ctx) => {
      const whole = `${String(n)}|`;
      const derivable = since !== undefined && Number.isFinite(Date.parse(since));
      const kept = derivable ? keptOf(state, { shelf, held, key: whole }, ages) : undefined;
      const list = kept === undefined ? undefined : await kept.read;
      if (since !== undefined && list?.kind === 'ok') return sinceFilter(list.value, since);
      const key = `${whole}${since ?? ''}`;
      const made = (): Op<readonly TrackerComment[], TrackerError> => methods.comments(n, since);
      return ctx.use(readThrough(state, { shelf, held, key, item: n, made }, ages, learn(n)));
    });
}

export function readsOf(
  state: State,
  methods: TrackerMethods,
  ages: Ages,
): Partial<TrackerMethods> {
  const { shelves } = state;
  const one = <A>(
    shelf: Shelf<A>,
    n: number,
    made: () => Op<A, TrackerError>,
  ): Op<A, TrackerError> => readThrough(state, { shelf, key: String(n), item: n, made }, ages);
  return {
    issue: (n) =>
      readThrough(
        state,
        {
          shelf: shelves.issue,
          held: shelves.heldIssue,
          key: String(n),
          item: n,
          made: () => methods.issue(n),
        },
        ages,
      ),
    comments: commentsRead(state, methods, ages),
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
        ages,
        (value) => {
          learnIDs(state, value, n);
        },
      ),
    pullLabels: (n) => one(shelves.pullLabels, n, () => methods.pullLabels(n)),
  };
}
